const assert = require('node:assert/strict')
const { clipboard, dialog, globalShortcut } = require('electron')

// Run against the generated board in a disposable profile, including reloads.
async function checkEditSettings({ window, run, reload, replacement }) {
  const size = window.getSize()
  const original = await run('JSON.stringify(config)')
  const info = await run('window.api.getAppInfo()')
  const pick = dialog.showOpenDialog
  const alert = dialog.showMessageBox
  const save = dialog.showSaveDialog
  const copy = clipboard.writeText
  const key = 'Ctrl+Alt+Shift+F24'
  try {
    await run(`
      for (const p of config.pages) for (const t of p.tiles) delete t.shortcut
      getTileBySlot(5).shortcut = '${key}'
      globalHotkeys = true
      syncGlobalHotkeys()`)
    assert.ok(globalShortcut.isRegistered(key))
    await run('document.getElementById("editModeBtn").click(); window.api.readConfig()')
    assert.ok(!globalShortcut.isRegistered(key))
    let diagnostics
    clipboard.writeText = value => { diagnostics = value }
    await run('openSetup("about")')
    await run('document.getElementById("settingsCopy").onclick()')
    assert.match(diagnostics, /paused, last registration: 1 working/)
    await run('closeSetup()')
    assert.ok(!globalShortcut.isRegistered(key))
    await run('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); window.api.readConfig()')
    assert.ok(globalShortcut.isRegistered(key))
    await run('globalHotkeys = false; syncGlobalHotkeys()')
    console.log('PASS  Edit releases the Windows shortcut and Escape restores it')

    // This suite uses Electron's synthetic media flag. Hardware checks run separately.
    await run('(' + liveControls.toString() + ')()')
    console.log('PASS  Stop Clips and Mute Mic remain independent inside Edit and Settings')

    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [replacement] })
    await run('(' + editClips.toString() + ')()')
    assert.equal(await run('getTileBySlot(0).file'), replacement)
    console.log('PASS  Edit, search, draft cancellation, file replacement, slot swap and shortcut consent')

    let warning
    let saves = 0
    dialog.showMessageBox = async (_, opts) => {
      warning = opts
      return { response: opts.cancelId }
    }
    dialog.showSaveDialog = async () => { saves++; return { canceled: true } }
    await run('openSetup()')
    await run('(' + settingsActions.toString() + ')()')
    assert.match(warning.message, /not encrypted/)
    assert.equal(saves, 0)
    await run('window.api.setCloseAction("tray")')
    await run('window.api.setCloseAction("invalid")')
    assert.equal(await run('window.api.getAppInfo().then(i => i.closeAction)'), 'tray')
    assert.equal(await run('document.getElementById("closePreference").value'), 'tray')
    window.setContentSize(464, 260)
    await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))')
    await run('(' + compactSettings.toString() + ')()')
    await reload()
    assert.deepEqual(await run('[currentPageIndex, getTileBySlot(0)?.label, clipEditor.editing, globalHotkeys, micSettings.enabled]'),
      [1, 'Edited clip', false, false, false])
    await run('openSetup("general")')
    await run('document.getElementById("rememberPage").click(); closeSetup(); saveConfig()')
    await reload()
    assert.equal(await run('currentPageIndex'), 0)
    console.log('PASS  Settings navigation, shared controls, conflicts, export warning, close preference and optional last page')
  } finally {
    dialog.showOpenDialog = pick
    dialog.showMessageBox = alert
    dialog.showSaveDialog = save
    clipboard.writeText = copy
    window.setSize(...size)
    await run('globalHotkeys = false; syncGlobalHotkeys()')
    await run('window.api.setCloseAction(' + JSON.stringify(info.closeAction) + ')')
    await run('window.api.writeConfig(' + original + ')')
    await reload()
  }
}

async function liveControls() {
  for (const dialog of ['clipEditor', 'helpModal']) {
    await setMicEnabled(true)
    playOrStopTile(getTileBySlot(5))
    if (dialog === 'clipEditor') {
      clipEditor.setMode(true)
      tileGrid.children[5].querySelector('.tile-play').click()
    } else await openSetup('about')
    const root = document.getElementById(dialog)
    const stop = root.querySelector('[data-stop]')
    const mute = root.querySelector('[data-mute]')
    if (!stop.offsetWidth || !mute.offsetWidth) throw new Error('Missing live controls in ' + dialog)
    stop.click()
    if (!audioEngine.micActive() || activeAudio.size) throw new Error('Stop must only affect clips')
    mute.click()
    if (audioEngine.micActive() || micSettings.enabled) throw new Error('Mute failed in ' + dialog)
    if (dialog === 'clipEditor') {
      document.getElementById('editCancel').click()
      clipEditor.setMode(false)
    } else closeSetup()
  }
}

async function editClips() {
  const $ = id => document.getElementById(id)
  const check = (ok, label) => { if (!ok) throw new Error(label) }
  const input = (id, value, type = 'input') => {
    $(id).value = value
    $(id).dispatchEvent(new Event(type, { bubbles: true }))
  }
  const altNine = () => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit9', key: '9', altKey: true }))
  const tile = getTileBySlot(5)
  const other = { ...getTileBySlot(0), id: 'other123', slot: 0, label: 'Swap me', shortcut: 'Alt+Digit9' }
  config.pages[1].tiles = [other]
  const before = JSON.stringify(config.pages)
  $('editModeBtn').click()
  altNine()
  tileGrid.children[5].querySelector('.tile-play').click()
  check(clipEditor.isOpen && !activeAudio.size && $('editName').value === tile.label, 'Edit without playback')
  input('editName', 'Discard')
  $('editClearKey').click()
  await $('editReplace').onclick()
  $('editCancel').click()
  check(!clipEditor.isOpen && before === JSON.stringify(config.pages), 'Cancel restores all fields')
  input('searchInput', 'Clap')
  searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  check(clipEditor.editing && !searchQuery, 'Escape clears search without leaving Edit')
  input('searchInput', 'Clap')
  searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  check(clipEditor.isOpen && !activeAudio.size, 'Search result opens editor without playback')
  input('editName', 'Edited clip')
  input('editVolume', 85)
  $('editColors').querySelector('[data-color="green"]').click()
  await $('editReplace').onclick()
  $('editKey').click()
  altNine()
  check(!shortcutModal.open && $('editSave').disabled, 'Taking a shortcut requires approval')
  $('editApprove').click()
  input('editPage', '1', 'change')
  check($('editSlot').value === '1', 'Default to the first free slot on a different page')
  input('editSlot', '0', 'change')
  $('editSave').click()
  check(!$('editApprove').checked && $('editSave').disabled && before === JSON.stringify(config.pages),
    'Changing the swap target requires fresh consent')
  $('editApprove').click()
  $('editSave').click()
  check(!clipEditor.isOpen && !searchQuery && currentPageIndex === 1 && getTileBySlot(0) === tile &&
    getTileBySlot(5, 0) === other && tile.color === 'green' && tile.volume === 0.85 &&
    tile.shortcut === 'Alt+Digit9' && !other.shortcut && !activeAudio.size, 'Save and swap across pages')
  for (let i = 0; i < 80 && levelRunning; i++) await new Promise(resolve => setTimeout(resolve, 10))
  await saveConfig()
}

async function settingsActions() {
  const $ = id => document.getElementById(id)
  const check = (ok, label) => { if (!ok) throw new Error(label) }
  const go = section => document.querySelector('[data-section="' + section + '"]').click()
  check($('section-audio').contains(deviceGroup) && $('section-audio').contains($('masterVolume')), 'Live mixer')
  check($('settingsRoute').title.includes(audioOutputSelect.selectedOptions[0].text), 'Persistent route')
  go('appearance')
  check($('section-appearance').contains($('displayOptions')), 'Shared display options')
  go('keys')
  $('shortcutFilter').value = 'Swap me'
  $('shortcutFilter').dispatchEvent(new Event('input'))
  check($('settingsKeyList').children.length === 1, 'Filter all pages')
  $('settingsKeyList').firstElementChild.click()
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit9', key: '9', altKey: true }))
  document.dispatchEvent(new KeyboardEvent('keyup', { code: 'AltLeft', key: 'Alt' }))
  check($('shortcutCaptureLabel').textContent.includes('Edited clip'), 'Conflict details survive releasing Alt')
  check(!$('replaceShortcut').hidden && !getTileBySlot(5, 0).shortcut, 'Reassignment waits for confirmation')
  $('shortcutCancelBtn').click()
  check(getTileBySlot(0).shortcut === 'Alt+Digit9', 'Cancel preserves existing shortcut')
  go('general')
  $('rememberPage').click()
  go('backups')
  await document.querySelector('[data-transfer="export"]').onclick()
  await saveConfig()
}

function compactSettings() {
  const $ = id => document.getElementById(id)
  const picker = $('settingsSelect')
  if (!picker.offsetWidth || picker.options.length !== 8) throw new Error('Compact settings picker')
  for (const option of picker.options) {
    picker.value = option.value
    picker.dispatchEvent(new Event('change'))
    const pane = $('section-' + option.value)
    const done = $('helpCloseBtn').getBoundingClientRect()
    if (!pane.offsetWidth || done.bottom > innerHeight || done.right > innerWidth ||
        $('settingsContent').scrollWidth > $('settingsContent').clientWidth + 1) {
      throw new Error('Compact settings layout: ' + option.value)
    }
  }
  $('helpCloseBtn').click()
  if (helpModal.open || !deviceToolbar.contains(deviceGroup) || !$('displayPanel').contains($('displayOptions')) ||
      helpModal.contains($('masterVolume'))) throw new Error('Return controls to the board')
}

module.exports = { checkEditSettings }
