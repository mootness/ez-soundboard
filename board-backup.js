// Only this main-process module handles board files. A portable ZIP contains
// one manifest and numbered, uncompressed clips. No original paths are needed.
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { crc32 } = require('node:zlib')
const { pipeline } = require('node:stream/promises')
const { Transform } = require('node:stream')
const yauzl = require('yauzl')
const yazl = require('yazl')
const fsp = fs.promises

const MEDIA_EXTS = [
  'mp3', 'wav', 'ogg', 'oga', 'opus', 'flac', 'm4a', 'aac', 'weba', 'webm', 'mka',
  'mp4', 'm4v', 'mov', 'mkv', 'ogv', '3gp'
]
const MAX_JSON = 16 * 1024 * 1024
const MAX_PAGES = 1000
const MANIFEST = 'soundboard.json'
const FORMAT = 'EZ Soundboard'
const colors = ['default', 'red', 'orange', 'green', 'blue', 'purple', 'pink']

function isMediaFile(filePath) {
  return typeof filePath === 'string' && !filePath.includes('\0') && path.isAbsolute(filePath) &&
    (process.platform !== 'win32' || /^[a-z]:[\\/][^:\0]+$/i.test(filePath)) &&
    MEDIA_EXTS.includes(path.extname(filePath).slice(1).toLowerCase())
}

function isClipEntry(name) {
  return typeof name === 'string' && /^audio\/[0-9]{5}\.[a-z0-9]+$/.test(name) &&
    MEDIA_EXTS.includes(path.extname(name).slice(1))
}

function check(ok, message) {
  if (!ok) throw new Error(message || 'This file does not contain a valid EZ Soundboard board.')
}

function volume(value = 1) {
  check(Number.isFinite(value) && value >= 0 && value <= 2, 'Invalid volume in the board.')
  return value
}

// Reconstruct the supported data fields, including v1.3.4's unversioned shape.
// Never import device IDs, live capture, global registration or cached loudness.
function cleanBoard(raw, packed = false) {
  check(Array.isArray(raw?.pages) && raw.pages.length > 0)
  check(raw.pages.length <= MAX_PAGES, 'A backup can contain up to 1,000 pages.')
  const keys = new Set()
  const pages = raw.pages.map(page => {
    check(typeof page?.name === 'string' && Array.isArray(page.tiles) && page.tiles.length <= 25)
    const slots = new Set()
    const tiles = page.tiles.map(tile => {
      check(Number.isInteger(tile?.slot) && tile.slot >= 0 && tile.slot < 25 && !slots.has(tile.slot),
        'Invalid or repeated tile position.')
      slots.add(tile.slot)
      check(typeof tile.label === 'string' && colors.includes(tile.color ?? 'default'))
      check(packed ? isClipEntry(tile.file) : isMediaFile(tile.file),
        'Invalid clip reference. JSON boards require full paths to supported media on a local or mapped drive.')
      const result = {
        id: randomUUID(), slot: tile.slot, label: tile.label, file: tile.file,
        color: tile.color ?? 'default', volume: volume(tile.volume)
      }
      if (tile.shortcut) {
        check(typeof tile.shortcut === 'string' && /^(Ctrl\+)?(Alt\+)?(Shift\+)?[A-Za-z0-9]+$/.test(tile.shortcut) &&
          !keys.has(tile.shortcut), 'Invalid or repeated shortcut.')
        keys.add(tile.shortcut)
        result.shortcut = tile.shortcut
      }
      return result
    })
    return { id: randomUUID(), name: page.name, tiles }
  })
  const s = raw.settings ?? {}
  check(typeof s === 'object' && !Array.isArray(s) && ['small', 'medium', 'large'].includes(s.tileSize ?? 'medium'))
  return {
    pages,
    settings: {
      masterVolume: volume(s.masterVolume), monitorVolume: volume(s.monitorVolume),
      tileSize: s.tileSize ?? 'medium', autoLevel: s.autoLevel !== false, globalHotkeys: false,
      mic: { enabled: false, volume: volume(s.mic?.volume), noiseSuppression: s.mic?.noiseSuppression !== false }
    }
  }
}

function encodeBoard(board, includesAudio) {
  const bytes = Buffer.from(JSON.stringify({ format: FORMAT, version: 1, includesAudio, ...board }, null, 2))
  check(bytes.length <= MAX_JSON, 'Board details exceed the 16 MiB backup limit.')
  return bytes
}

function parseBoard(bytes, packed) {
  let raw
  try {
    raw = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('Could not read the board JSON. Check that the backup is complete.')
  }
  if (packed || raw?.format != null || raw?.version != null || raw?.includesAudio != null) {
    check(raw?.format === FORMAT && raw.version === 1 && raw.includesAudio === packed,
      'Unsupported backup format. Import portable ZIPs directly without extracting them.')
  }
  return cleanBoard(raw, packed)
}

function clipsFor(board) {
  const clips = new Map()
  for (const page of board.pages) {
    for (const tile of page.tiles) {
      let clip = clips.get(tile.file)
      if (!clip) {
        const number = String(clips.size + 1).padStart(5, '0')
        const name = number + path.extname(tile.file).toLowerCase()
        clip = { source: tile.file, name, tiles: [] }
        clips.set(tile.file, clip)
      }
      clip.tiles.push(tile)
    }
  }
  return [...clips.values()]
}

async function missingFiles(clips, signal) {
  const missing = []
  for (const clip of clips) {
    signal?.throwIfAborted()
    try {
      const stat = await fsp.stat(clip.source)
      if (!stat.isFile()) throw new Error()
      clip.size = stat.size
    } catch {
      missing.push(path.basename(clip.source))
    }
  }
  return missing
}

// Never write an incomplete export directly over a working backup.
async function exportBoard(raw, target, { includeAudio, signal, progress = () => {} }) {
  check(path.extname(target).toLowerCase() === (includeAudio ? '.zip' : '.json'), 'Choose the matching backup file extension.')
  const board = cleanBoard(raw)
  const clips = clipsFor(board)
  const missing = await missingFiles(clips, signal)
  if (includeAudio) {
    check(!missing.length, 'Missing or unreadable files (' + missing.length + '): ' + missing.slice(0, 4).join(', ') +
      '. Reassign these clips or export a board-only JSON instead.')
    for (const clip of clips) {
      for (const tile of clip.tiles) tile.file = 'audio/' + clip.name
    }
  }
  const manifest = encodeBoard(board, includeAudio)
  const temp = path.join(path.dirname(target), '.ez-' + randomUUID() + '.tmp')
  try {
    signal?.throwIfAborted()
    if (includeAudio) {
      const zip = new yazl.ZipFile()
      let active
      zip.on('error', error => zip.outputStream.destroy(error))
      zip.addBuffer(manifest, MANIFEST, { compress: false })
      for (const [index, clip] of clips.entries()) {
        zip.addReadStreamLazy('audio/' + clip.name, { compress: false, size: clip.size }, callback => {
          if (signal?.aborted) return callback(signal.reason)
          progress(index + 1, clips.length)
          active = fs.createReadStream(clip.source)
          active.on('error', error => zip.outputStream.destroy(error))
          callback(null, active)
        })
      }
      zip.end()
      try {
        await pipeline(zip.outputStream, fs.createWriteStream(temp, { flags: 'wx' }), { signal })
      } finally {
        active?.destroy()
      }
    } else {
      await fsp.writeFile(temp, manifest, { flag: 'wx', signal })
    }
    signal?.throwIfAborted()
    await fsp.rename(temp, target)
    return { files: clips.length, missing }
  } finally {
    await fsp.rm(temp, { force: true })
  }
}

// Read only the stored (uncompressed) ZIP entries produced by this app.
// Numbered destinations are generated locally, never joined from ZIP paths.
async function indexZip(zip, signal) {
  check(zip.entryCount <= MAX_PAGES * 25 + 1, 'Too many files in the backup.')
  let total = 0
  const entries = new Map()
  for await (const entry of zip.eachEntry()) {
    signal?.throwIfAborted()
    const name = entry.fileName
    check(name === MANIFEST || isClipEntry(name), 'Unexpected file in the backup.')
    check(!entries.has(name) && !entry.isEncrypted() && entry.compressionMethod === 0 &&
      entry.compressedSize === entry.uncompressedSize, 'Unsupported or duplicate ZIP entry.')
    total += entry.uncompressedSize
    check(Number.isSafeInteger(total) && total <= zip.fileSize, 'Invalid backup size.')
    entries.set(name, entry)
  }
  const meta = entries.get(MANIFEST)
  check(meta && meta.uncompressedSize <= MAX_JSON, 'Missing or oversized soundboard.json in the ZIP.')
  const chunks = []
  const input = await zip.openReadStreamPromise(meta)
  for await (const chunk of input) chunks.push(chunk)
  const bytes = Buffer.concat(chunks)
  check(bytes.length === meta.uncompressedSize && crc32(bytes) === meta.crc32, 'Damaged board in the ZIP.')
  entries.delete(MANIFEST)
  return { board: parseBoard(bytes, true), entries }
}

async function copyClip(clip, destination, zip, signal) {
  const entry = clip.entry
  const input = zip ? await zip.openReadStreamPromise(entry) : fs.createReadStream(clip.source)
  let size = 0
  let checksum = 0
  const verify = new Transform({
    transform(chunk, encoding, next) {
      size += chunk.length
      if (entry) checksum = crc32(chunk, checksum)
      next(null, chunk)
    }
  })
  await pipeline(input, verify, fs.createWriteStream(destination, { flags: 'wx' }), { signal })
  check(size === clip.size && (!entry || checksum === entry.crc32),
    'A clip is incomplete or damaged. The current board has been kept.')
}

const HISTORY = 'Board history'

// No await between snapshot and replacement. A failed rename never falls back
// to truncating the live board. History remains independent of startup backups.
function replaceBoard(dir, board, previous) {
  const history = path.join(dir, HISTORY)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const saved = path.join(history, stamp + '-' + randomUUID().slice(0, 8) + '.json')
  const temp = path.join(dir, '.import-' + randomUUID() + '.tmp')
  const old = encodeBoard(cleanBoard(previous()), false)
  fs.mkdirSync(history, { recursive: true })
  try {
    fs.writeFileSync(temp, JSON.stringify(board, null, 2), { flag: 'wx' })
    fs.writeFileSync(saved + '.tmp', old, { flag: 'wx' })
    fs.renameSync(saved + '.tmp', saved)
    fs.renameSync(temp, path.join(dir, MANIFEST))
  } catch (error) {
    fs.rmSync(temp, { force: true })
    fs.rmSync(saved + '.tmp', { force: true })
    throw error
  }
  return saved
}

async function importBoard(file, dir, { previous, confirm, progress = () => {}, signal }) {
  const packed = path.extname(file).toLowerCase() === '.zip'
  check(packed || path.extname(file).toLowerCase() === '.json', 'Choose a ZIP or JSON board.')
  const mediaRoot = path.join(dir, 'Imported audio')
  let zip, folder
  try {
    let board, entries
    if (packed) {
      zip = await yauzl.openPromise(file, { autoClose: false, strictFileNames: true })
      const result = await indexZip(zip, signal)
      board = result.board
      entries = result.entries
    } else {
      const stat = await fsp.stat(file)
      check(stat.isFile() && stat.size <= MAX_JSON, 'Choose a board JSON file up to 16 MiB.')
      board = parseBoard(await fsp.readFile(file, { signal }), false)
    }
    const clips = clipsFor(board)
    if (packed) {
      check(entries.size === clips.length, 'The files in the ZIP do not match this board.')
      for (const clip of clips) {
        clip.entry = entries.get(clip.source)
        check(clip.entry, 'The ZIP is missing a referenced clip.')
        clip.size = clip.entry.uncompressedSize
      }
    }
    const missing = packed ? [] : await missingFiles(clips, signal)
    const summary = {
      packed, pages: board.pages.length, tiles: board.pages.reduce((n, p) => n + p.tiles.length, 0),
      files: clips.length, bytes: clips.reduce((n, clip) => n + (clip.size || 0), 0), missing
    }
    signal?.throwIfAborted()
    const action = await confirm(summary)
    if (action === 'cancel') return null
    check(action === 'copy' || (action === 'link' && !packed), 'Invalid import choice.')
    if (action === 'copy' && clips.length) {
      check(!missing.length, 'Some clips are missing. Choose to keep file links or locate the clips first.')
      await fsp.mkdir(mediaRoot, { recursive: true })
      folder = await fsp.mkdtemp(path.join(mediaRoot, 'board-'))
      for (const [index, clip] of clips.entries()) {
        signal?.throwIfAborted()
        progress(index + 1, clips.length)
        const destination = path.join(folder, clip.name)
        await copyClip(clip, destination, zip, signal)
        for (const tile of clip.tiles) tile.file = destination
      }
    }
    signal?.throwIfAborted()
    const saved = replaceBoard(dir, board, previous)
    folder = null // ownership passed to the installed board
    return { saved, ...summary }
  } finally {
    zip?.close()
    if (folder && path.dirname(folder) === mediaRoot && path.basename(folder).startsWith('board-')) {
      await fsp.rm(folder, { recursive: true, force: true, maxRetries: 4 })
    }
  }
}

module.exports = { exportBoard, importBoard, MEDIA_EXTS, isMediaFile, HISTORY }
