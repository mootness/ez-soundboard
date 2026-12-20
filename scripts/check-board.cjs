const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { once } = require('node:events')
const { dialog, globalShortcut } = require('electron')

// These functions run in the renderer. Use the real DOM, listeners, IPC and disk
// storage. Only the native file picker is replaced with a known test selection.
async function editBoard() {
  const failures = []
  function check(ok, action) {
    if (!ok) failures.push(action)
  }
  async function until(predicate) {
    for (let n = 0; n < 200; n++) {
      if (predicate()) return
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    throw new Error('Timed out waiting for ' + predicate)
  }
  const $ = selector => document.querySelector(selector)
  const slot = n => $('.tile[data-slot="' + n + '"]')
  const click = selector => $(selector).click()
  const right = tile => tile.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  function input(selector, value) {
    $(selector).value = value
    $(selector).dispatchEvent(new Event('input', { bubbles: true }))
  }
  const key = (code, options = {}) => document.dispatchEvent(
    new KeyboardEvent('keydown', { key: code, code, bubbles: true, cancelable: true, ...options }))

  click('#importFolderBtn')
  await until(() => config.pages.length >= 2 && !levelRunning)
  const [first, second] = config.pages
  check(first.tiles.length === 20 && second.tiles.length === 1, 'import only files, filling 20 + 1 tiles')
  check(first.tiles.every(t => Number.isFinite(t.level?.lufs)), 'auto-level imported clips')
  click('.page-tab')
  click('.size-btn[data-size="large"]')
  check(document.querySelectorAll('.tile:not(.tile-empty)').length === 20, 'keep populated slots visible after resizing')
  click('.size-btn[data-size="small"]')
  check(tileGrid.children.length === 25, 'small grid')
  click('.size-btn[data-size="medium"]')
  const original = first.tiles[0].label
  right(slot(0))
  click('#ctxRename')
  click('#renameModal') // cancel by clicking the backdrop
  right(slot(1))
  click('#ctxRename')
  input('#renameInput', 'Clap')
  click('#renameConfirmBtn')
  check(first.tiles[0].label === original && first.tiles[1].label === 'Clap', 'cancelled rename must not change another tile')
  const tab = $('.page-tab .tab-name')
  tab.click()
  check(tab.isConnected, 'first click must preserve the double-click rename target')
  $('.page-tab .tab-name').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  input('#renameInput', 'Favourites')
  click('#renameConfirmBtn')
  check(first.name === 'Favourites', 'rename page')
  input('#masterVolume', 160)
  right(slot(1))
  input('#ctxVolume', 180)
  click('.color-swatch[data-color="purple"]')
  check(first.tiles[1].volume === 1.8 && first.tiles[1].color === 'purple', 'per-tile volume and color')
  input('#searchInput', 'cLaP')
  check(tileGrid.children.length === 1 && $('.search-page-badge')?.textContent === 'Favourites', 'search across pages')
  click('#searchClearBtn')

  right(slot(1))
  click('#ctxSetShortcut')
  key('KeyK', { altKey: true })
  key('KeyX', { repeat: true })
  check(first.tiles[1].shortcut === 'Alt+KeyK', 'ignore extra key during assignment confirmation')
  click('#shortcutCancelBtn')
  right(slot(2))
  click('#ctxSetShortcut')
  await new Promise(resolve => setTimeout(resolve, 900))
  check(!shortcutModal.classList.contains('hidden'), 'stale shortcut timer must not close the next dialog')
  if (shortcutModal.classList.contains('hidden')) showShortcutModal(first.tiles[2])
  key('KeyJ', { altKey: true })
  click('#shortcutCancelBtn')
  document.activeElement?.blur()
  key('KeyJ', { altKey: true })
  check(activeAudio.has(first.tiles[2].id), 'local shortcut playback')
  click('#stopAllBtn')
  check(activeAudio.size === 0, 'stop all clips')
  slot(2).click()
  right(slot(2))
  click('#ctxChangeFile')
  await until(() => first.tiles[2].file.endsWith('replacement.wav') && !levelRunning)
  check(!activeAudio.has(first.tiles[2].id), 'stop old clip on file reassignment')
  click('#stopAllBtn')

  const drag = new DataTransfer()
  slot(1).dispatchEvent(new DragEvent('dragstart', { dataTransfer: drag }))
  slot(5).dispatchEvent(new DragEvent('drop', { dataTransfer: drag }))
  check(first.tiles[1].slot === 5 && first.tiles[5].slot === 1, 'swap occupied slots')
  click('.page-tab-add')
  click('.page-tab-add')
  const selected = config.pages[2]
  click('.page-tab[data-idx="2"]')
  click('.page-tab[data-idx="1"] .tab-close')
  // The previous GitHub archive predates the Store branch confirmation.
  if ($('#removeDialog')?.open) click('#removeConfirm')
  check(!config.pages.includes(second), 'remove the requested page')
  check(getPage() === selected, 'preserve selected page when an earlier page closes')
  click('.page-tab[data-idx="0"]')
  await saveConfig()
  return failures
}

// Capture only this app's callback while still registering the combination
// through Windows. Do not synthesize keyboard input into other applications.
async function checkShortcut(run) {
  const register = globalShortcut.register
  let fire
  globalShortcut.register = function (accelerator, callback) {
    if (accelerator === 'Ctrl+Alt+Shift+F24') fire = callback
    return register.call(this, accelerator, callback)
  }
  try {
    await run(`(async () => {
      for (const tile of getPage().tiles) delete tile.shortcut
      getTileBySlot(5).shortcut = 'Ctrl+Alt+Shift+F24'
      globalHotkeys = true
      await syncGlobalHotkeys()
    })()`)
    assert.ok(globalShortcut.isRegistered('Ctrl+Alt+Shift+F24'))
    fire()
    assert.equal(await run(`(async () => {
      for (let i = 0; i < 30; i++) {
        if (activeAudio.has(getTileBySlot(5).id) && audioEngine.levels().output > -50) return true
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      return false
    })()`), true, 'The bound callback should play the correct clip while hidden')
    console.log('PASS  Windows registration and simulated global shortcut callback to hidden tile playback')
  } finally {
    globalShortcut.register = register
    await run('stopAll(); globalHotkeys = false; syncGlobalHotkeys()')
  }
  assert.equal(globalShortcut.isRegistered('Ctrl+Alt+Shift+F24'), false)
}

async function checkBoard({ page, run, profile, tone, window, github }) {
  const dir = path.join(profile, 'import')
  fs.mkdirSync(dir)
  const wav = tone()
  for (let i = 1; i <= 21; i++) fs.writeFileSync(path.join(dir, String(i).padStart(2, '0') + '.wav'), wav)
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignore me')
  fs.mkdirSync(path.join(dir, 'z-directory.wav'))
  const replacement = path.join(profile, 'replacement.wav')
  fs.writeFileSync(replacement, wav)
  const pick = dialog.showOpenDialog
  dialog.showOpenDialog = async (_, opts) => ({
    canceled: false,
    filePaths: [opts.properties.includes('openDirectory') ? dir : replacement]
  })
  let failures
  try {
    failures = await run('(' + editBoard.toString() + ')()')
  } finally {
    dialog.showOpenDialog = pick
  }
  async function reload() {
    const loaded = once(page, 'did-finish-load')
    page.reload()
    await loaded
    await run(`(async () => {
      while (!document.querySelector('#tileGrid > *') || switchingRoute || lastHotkeySync === null)
        await new Promise(r => setTimeout(r, 30))
    })()`)
  }
  await reload()
  assert.deepEqual(await run('[getPage().name, getTileBySlot(5).label, getTileBySlot(5).volume, getTileBySlot(5).color, masterVolume]'),
    ['Favourites', 'Clap', 1.8, 'purple', 1.6])
  assert.ok(fs.existsSync(path.join(profile, 'soundboard.backup.json')))
  console.log('PASS  Reload restored the saved page, label, position, color and volumes')
  await checkShortcut(run)
  const file = path.join(profile, 'soundboard.json')
  const backup = path.join(profile, 'soundboard.backup.json')
  // A controller can leave syntactically valid JSON without an actual board.
  // A recovered older preference must not silently re-enable the microphone.
  const older = JSON.parse(fs.readFileSync(backup, 'utf8'))
  older.settings.mic.enabled = true
  older.settings.mic.remember = true
  older.settings.globalHotkeys = true
  fs.writeFileSync(backup, JSON.stringify(older))
  console.log('Testing intentionally incomplete JSON board. A config warning is expected.')
  fs.writeFileSync(file, JSON.stringify({ pages: [] }))
  await reload()
  assert.equal(await run('getPage().name'), 'Favourites', 'Restore the last usable board')
  assert.equal(await run('micSettings.enabled || micSettings.remember || audioEngine.micActive() || globalHotkeys'), false)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pages[0].name, 'Favourites')
  assert.ok(fs.readdirSync(profile).some(name => name.startsWith('soundboard.damaged-')))
  console.log('PASS  Recovered from an incomplete board and kept Mic off')
  // Simulate a saved route disappearing between launches using fake devices.
  const disconnected = JSON.parse(fs.readFileSync(file, 'utf8'))
  disconnected.settings.audioOutputDeviceId = 'absent-output-for-test'
  disconnected.settings.mic.enabled = true
  disconnected.settings.mic.remember = true
  console.log('Testing intentionally missing device. A route warning is expected.')
  fs.writeFileSync(file, JSON.stringify(disconnected))
  await reload()
  assert.deepEqual(await run('[selectedSinkId, micSettings.enabled, audioEngine.micActive()]'), ['', false, false])
  const savedMic = JSON.parse(fs.readFileSync(file, 'utf8')).settings.mic
  assert.equal(savedMic.enabled, false)
  assert.equal(savedMic.remember, true)
  console.log('PASS  Missing saved Output disabled mic restoration')
  if (!github) await require('./check-safety.cjs').checkSafety({ window, run, reload })
  if (!github) await require('./check-controls.cjs').checkControls({ window, run, reload, replacement })
  if (!github) await require('./check-edit-settings.cjs').checkEditSettings({ window, run, reload, replacement })
  await run('micRememberBox.click(); saveConfig()')
  assert.deepEqual(failures, [])
  console.log('PASS  Folder import, editing, resizing, search, shortcuts, clip replacement and page navigation')
}
module.exports = { checkBoard }
