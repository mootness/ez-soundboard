const fs = require('node:fs')
const path = require('node:path')
const { once } = require('node:events')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')
const { Menu, dialog } = require('electron')

// Run in the archived app after the persistence check. Only the native picker
// and confirmation responses are substituted. No real profile is opened.
async function checkBackups({ temp, profile, page, run, tone }) {
  const legacyDir = path.join(temp, 'ez-soundboard')
  fs.mkdirSync(legacyDir)
  const original = path.join(legacyDir, 'soundboard.json')
  const media = path.join(legacyDir, 'Portable café #1.wav')
  const sample = tone()
  fs.writeFileSync(media, sample)
  const legacy = JSON.stringify({
    pages: [{ name: 'From 1.3.4', id: 'p1', tiles: [
      { id: 'one', label: 'Portable', shortcut: 'Alt+Digit8', color: 'blue', volume: 1.3, slot: 0, file: media }
    ] }],
    settings: { globalHotkeys: true, masterVolume: 0.8, mic: { enabled: true, remember: true, deviceId: 'old' } }
  })
  fs.writeFileSync(original, legacy)
  const items = Menu.getApplicationMenu().items.find(item => item.label === 'File').submenu.items
  function click(text) {
    const command = items.find(item => item.label.startsWith(text))
    assert.ok(command, 'Missing File command ' + text)
    command.click()
  }

  let selection, answer, destination, saved
  let exportWarnings = 0, savePickers = 0
  const originalDialogs = {
    showOpenDialog: dialog.showOpenDialog, showSaveDialog: dialog.showSaveDialog, showMessageBox: dialog.showMessageBox
  }
  dialog.showOpenDialog = async (_, options) => {
    const file = selection || options.defaultPath
    assert.ok(file.startsWith(temp + path.sep))
    return { canceled: false, filePaths: [file] }
  }
  dialog.showSaveDialog = async () => {
    savePickers++
    return { canceled: false, filePath: destination }
  }
  dialog.showMessageBox = async (_, options) => {
    assert.notEqual(options.type, 'error', options.detail)
    if (!options.buttons) {
      assert.equal(options.type, 'info')
      saved = true
      return { response: 0 }
    }
    if (options.title === 'Import Soundboard') {
      assert.equal(await run("transferDialog.open && getComputedStyle(transferMute).display === 'none'"), true)
    } else if (options.title === 'Export Soundboard') {
      assert.equal(options.type, 'warning')
      assert.match(options.message, /not encrypted/)
      assert.match(options.detail, /complete videos and embedded metadata/)
      assert.match(options.detail, /full file paths.*Windows username/)
      assert.match(options.detail, /Synced folders/)
      assert.equal(options.buttons[options.defaultId], 'Cancel')
      assert.equal(options.cancelId, options.defaultId)
      exportWarnings++
    }
    const index = options.buttons.indexOf(answer)
    assert.ok(index >= 0, 'Expected a dialog offering ' + answer)
    return { response: index }
  }

  async function load(command, choice, file) {
    selection = file
    answer = choice
    const loaded = once(page, 'did-finish-load')
    click(command)
    await loaded
    await run(`(async () => {
      while (!document.querySelector('#tileGrid > *') || switchingRoute || lastHotkeySync === null || levelRunning)
        await new Promise(r => setTimeout(r, 30))
    })()`)
    assert.equal(await run('audioEngine.micActive() || micSettings.enabled || micRememberBox.checked || globalHotkeys'), false)
  }
  async function save(choice, ext) {
    destination = path.join(temp, 'Exported.' + ext)
    answer = choice
    saved = false
    click('Export Soundboard')
    for (let i = 0; i < 200 && !saved; i++) await wait(25)
    assert.ok(saved && fs.existsSync(destination))
    return destination
  }
  try {
    // Cancelling before commit leaves the board and history alone.
    answer = 'Cancel'
    let promptClosed = false
    const show = dialog.showMessageBox
    dialog.showMessageBox = async (...args) => {
      const response = await show(...args)
      promptClosed = true
      return response
    }
    click('Migrate from')
    for (let i = 0; i < 100 && !promptClosed; i++) await wait(25)
    assert.ok(promptClosed)
    assert.equal(await run("!transferDialog.open && getPage().name === 'Favourites'"), true)
    assert.ok(!fs.existsSync(path.join(profile, 'Board history')))
    dialog.showMessageBox = show
    click('Export Soundboard')
    await wait(25)
    assert.equal(exportWarnings, 1)
    assert.equal(savePickers, 0, 'Cancel must stop before choosing a destination')
    await load('Migrate from', 'Import with Links')
    assert.deepEqual(await run('[getPage().name, getTileBySlot(0).shortcut, masterVolume, getTileBySlot(0).file]'),
      ['From 1.3.4', 'Alt+Digit8', 0.8, media])
    const json = await save('Board Only (JSON)', 'json')
    assert.equal(JSON.parse(fs.readFileSync(json, 'utf8')).pages[0].tiles[0].file, media)
    const zip = await save('Include Files (ZIP)', 'zip')
    assert.equal(exportWarnings, 3)
    assert.equal(savePickers, 2)
    console.log('PASS  Export privacy warning before each save. Cancel skips the file picker')
    await load('Restore Previous Board', 'Import with Links')
    assert.equal(await run('getPage().name'), 'Favourites')
    fs.renameSync(media, media + '.moved')
    await load('Import Soundboard', 'Import and Copy Files', zip)
    const copied = await run('getTileBySlot(0).file')
    assert.ok(copied.startsWith(path.join(profile, 'Imported audio') + path.sep))
    assert.deepEqual(fs.readFileSync(copied), sample)
    assert.equal(await run(`(async () => {
      document.querySelector('.tile[data-slot="0"]').click()
      for (let i = 0; i < 30; i++) {
        if (audioEngine.levels().output > -50) { stopAll(); return true }
        await new Promise(r => setTimeout(r, 25))
      }
      return false
    })()`), true)
    assert.equal(fs.readFileSync(original, 'utf8'), legacy)
    console.log('PASS  File menu migrated a v1.3.4 board, exported JSON and ZIP, restored history and played the portable copy without its source')
  } finally {
    Object.assign(dialog, originalDialogs)
  }
}

module.exports = { checkBackups }
