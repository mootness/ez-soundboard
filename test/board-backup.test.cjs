const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { pipeline } = require('node:stream/promises')
const yazl = require('yazl')
const { exportBoard, importBoard, HISTORY } = require('../board-backup')

function fixture(t) {
  const base = os.tmpdir()
  const root = fs.mkdtempSync(path.join(base, 'ez-board-test-'))
  t.after(() => {
    if (path.dirname(root) === base && path.basename(root).startsWith('ez-board-test-')) {
      fs.rmSync(root, { recursive: true, maxRetries: 3 })
    }
  })
  const dir = path.join(root, 'profile')
  fs.mkdirSync(dir)
  const live = path.join(dir, 'soundboard.json')
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
  const previous = () => read(live)
  fs.writeFileSync(live, JSON.stringify({ pages: [{ name: 'Original', tiles: [] }] }))
  const clip = folder => {
    fs.mkdirSync(path.join(root, folder))
    const file = path.join(root, folder, 'Clap #1 + 50% café.wav')
    fs.writeFileSync(file, folder + '-audio')
    return file
  }
  const a = clip('a'), b = clip('b')
  const tile = { id: 't1', label: 'Quick clap', file: a, slot: 21, shortcut: 'Ctrl+Alt+Digit1', volume: 1.7, color: 'purple' }
  const board = {
    pages: [
      { id: 'p1', name: 'First', tiles: [tile, { ...tile, id: 't2', file: b, slot: 0, shortcut: 'F7' }] },
      { id: 'p2', name: 'Second', tiles: [{ ...tile, id: 't3', shortcut: null }] }
    ],
    settings: {
      masterVolume: 0, monitorVolume: 1.2, tileSize: 'small', autoLevel: false,
      mic: { enabled: true, volume: 0.6, deviceId: 'old-input', noiseSuppression: false },
      globalHotkeys: true, audioOutputDeviceId: 'old-headset', monitorOutputDeviceId: 'old-monitor'
    }
  }
  const zip = path.join(root, 'board.zip')
  const json = path.join(root, 'board.json')
  const load = (file, choice, options = {}) => importBoard(file, dir, { previous, confirm: () => choice, ...options })
  return { root, dir, live, previous, read, load, a, b, board, zip, json }
}

test('portable archive keeps distinct files with matching names and copies shared media only once', async t => {
  const f = fixture(t)
  const old = structuredClone(f.board)
  const result = await exportBoard(f.board, f.zip, { includeAudio: true })
  assert.deepEqual(f.board, old)
  assert.equal(result.files, 2)
  const bytes = fs.readFileSync(f.zip)
  assert.ok(!bytes.includes(Buffer.from(JSON.stringify(f.root).slice(1, -1))))
  assert.ok(!bytes.includes('old-headset'))
  fs.renameSync(f.a, f.a + '.moved')
  fs.renameSync(f.b, f.b + '.moved')
  const imported = await f.load(f.zip, 'copy')
  assert.equal(imported.tiles, 3)
  assert.equal(imported.files, 2)
  const board = f.previous()
  const [a, b] = board.pages[0].tiles
  assert.equal(a.file, board.pages[1].tiles[0].file)
  assert.notEqual(a.file, b.file)
  assert.equal(fs.readFileSync(a.file, 'utf8'), 'a-audio')
  assert.equal(fs.readFileSync(b.file, 'utf8'), 'b-audio')
  assert.equal(f.read(imported.saved).pages[0].name, 'Original')
  await f.load(imported.saved, 'link')
  assert.equal(f.previous().pages[0].name, 'Original')
  assert.equal(fs.readdirSync(path.join(f.dir, HISTORY)).length, 2)
})

test('v1.3.4 JSON and exported JSON round-trip the board without resuming capture or global shortcuts', async t => {
  const f = fixture(t)
  fs.writeFileSync(f.json, '\uFEFF' + JSON.stringify(f.board))
  await f.load(f.json, 'link')
  const loaded = f.previous()
  const tile = loaded.pages[0].tiles[0]
  assert.deepEqual({ ...tile, id: 't1' }, f.board.pages[0].tiles[0])
  assert.deepEqual(loaded.settings, {
    masterVolume: 0, monitorVolume: 1.2, tileSize: 'small', autoLevel: false, globalHotkeys: false,
    mic: { enabled: false, volume: 0.6, noiseSuppression: false }
  })
  await exportBoard(loaded, f.json, { includeAudio: false })
  assert.equal(f.read(f.json).pages[0].tiles[0].file, f.a)
  await f.load(f.json, 'copy')
  const copied = f.previous().pages[0].tiles[0].file
  assert.notEqual(copied, f.a)
  assert.deepEqual(fs.readFileSync(copied), fs.readFileSync(f.a))
})

test('missing clips are reported before import and cannot silently produce a partial ZIP', async t => {
  const f = fixture(t)
  fs.renameSync(f.a, f.a + '.moved')
  fs.writeFileSync(f.zip, 'keep existing export')
  await assert.rejects(exportBoard(f.board, f.zip, { includeAudio: true }), /Missing/)
  assert.equal(fs.readFileSync(f.zip, 'utf8'), 'keep existing export')
  const result = await exportBoard(f.board, f.json, { includeAudio: false })
  assert.deepEqual(result.missing, [path.basename(f.a)])
  let summary
  await f.load(f.json, null, { confirm: details => { summary = details; return 'cancel' } })
  assert.deepEqual(summary.missing, result.missing)
  assert.equal(f.previous().pages[0].name, 'Original')
  await f.load(f.json, 'link')
  assert.equal(f.previous().pages[0].tiles[0].file, f.a)
})

test('remembering a live microphone is local to the current board and never travels with a backup', async t => {
  const f = fixture(t)
  f.board.settings.mic.remember = true
  fs.writeFileSync(f.live, JSON.stringify(f.board))
  const expected = { enabled: false, volume: 0.6, noiseSuppression: false }
  await exportBoard(f.board, f.json, { includeAudio: false })
  await exportBoard(f.board, f.zip, { includeAudio: true })
  assert.deepEqual(f.read(f.json).settings.mic, expected)
  assert.ok(!fs.readFileSync(f.zip).includes('"remember"'))
  const imported = await f.load(f.zip, 'copy')
  assert.deepEqual(f.read(imported.saved).settings.mic, expected)
  assert.deepEqual(f.previous().settings.mic, expected)
  await f.load(imported.saved, 'link')
  assert.deepEqual(f.previous().settings.mic, expected)
  assert.equal(f.board.settings.mic.remember, true)
})

test('cancelling during export or import keeps existing files and cleans up temporary copies', async t => {
  const f = fixture(t)
  const options = () => {
    const controller = new AbortController()
    return { signal: controller.signal, progress: () => controller.abort() }
  }
  fs.writeFileSync(f.zip, 'older')
  await assert.rejects(exportBoard(f.board, f.zip, { includeAudio: true, ...options() }), { name: 'AbortError' })
  assert.equal(fs.readFileSync(f.zip, 'utf8'), 'older')
  assert.ok(!fs.readdirSync(f.root).some(n => n.endsWith('.tmp')))
  await exportBoard(f.board, f.zip, { includeAudio: true })
  await assert.rejects(f.load(f.zip, 'copy', options()), { name: 'AbortError' })
  assert.equal(f.previous().pages[0].name, 'Original')
  assert.deepEqual(fs.readdirSync(path.join(f.dir, 'Imported audio')), [])
})

test('damaged media is rejected before replacing the live board', async t => {
  const f = fixture(t)
  await exportBoard(f.board, f.zip, { includeAudio: true })
  const bytes = fs.readFileSync(f.zip)
  const pos = bytes.indexOf('b-audio')
  assert.ok(pos > 0)
  bytes[pos] ^= 1
  fs.writeFileSync(f.zip, bytes)
  await assert.rejects(f.load(f.zip, 'copy'), /damaged/)
  assert.equal(f.previous().pages[0].name, 'Original')
  assert.deepEqual(fs.readdirSync(path.join(f.dir, 'Imported audio')), [])
})

test('a failed history save prevents replacement and discards staged media', async t => {
  const f = fixture(t)
  await exportBoard(f.board, f.zip, { includeAudio: true })
  fs.writeFileSync(path.join(f.dir, HISTORY), 'cannot make a directory here')
  await assert.rejects(f.load(f.zip, 'copy'))
  assert.equal(f.previous().pages[0].name, 'Original')
  assert.deepEqual(fs.readdirSync(path.join(f.dir, 'Imported audio')), [])
})

test('malformed layouts and unsupported versions never reach the replacement prompt', async t => {
  const f = fixture(t)
  const repeated = structuredClone(f.board)
  repeated.pages[0].tiles[0].slot = 0
  for (const invalid of [{ pages: [] }, repeated, { ...f.board, version: 99 }, { ...f.board, settings: { masterVolume: 50 } }]) {
    fs.writeFileSync(f.json, JSON.stringify(invalid))
    let prompted = false
    await assert.rejects(f.load(f.json, null, { confirm() { prompted = true; return 'link' } }))
    assert.equal(prompted, false)
  }
  assert.equal(f.previous().pages[0].name, 'Original')
})

test('portable import accepts only exact manifest references and numbered audio entries', async t => {
  const f = fixture(t)
  const zip = new yazl.ZipFile()
  zip.addBuffer(Buffer.from('{}'), 'soundboard.json', { compress: false })
  zip.addBuffer(Buffer.from('not audio'), 'unknown.txt', { compress: false })
  zip.end()
  await pipeline(zip.outputStream, fs.createWriteStream(f.zip))
  await assert.rejects(f.load(f.zip, 'copy'), /Unexpected file/)
  assert.equal(f.previous().pages[0].name, 'Original')
})

test('multi-chunk media survives a streamed ZIP round trip byte for byte', async t => {
  const f = fixture(t)
  const bytes = Buffer.alloc(4 * 1024 * 1024 + 7)
  for (let offset = 0; offset < bytes.length; offset += 1021) bytes[offset] = offset % 255
  fs.writeFileSync(f.a, bytes)
  await exportBoard(f.board, f.zip, { includeAudio: true })
  await f.load(f.zip, 'copy')
  assert.ok(fs.readFileSync(f.previous().pages[0].tiles[0].file).equals(bytes))
})

test('empty board is still a usable portable backup', async t => {
  const f = fixture(t)
  await exportBoard(f.previous(), f.zip, { includeAudio: true })
  const imported = await f.load(f.zip, 'copy')
  assert.equal(imported.files, 0)
  assert.equal(f.previous().pages[0].name, 'Original')
})
