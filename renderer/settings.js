// Settings uses the same device pickers, mixer and display options as the board.
// Reparenting the controls avoids duplicate listeners and stale device choices.
const settingsUI = (() => {
  const $ = id => document.getElementById(id)
  const picker = $('settingsSelect')
  const buttons = [...$('settingsNav').querySelectorAll('button')]
  const mixer = document.querySelector('.mixer')
  const micPicker = $('micDeviceRow')
  const display = $('displayOptions')
  const status = $('settingsStatus')

  function updateLiveControls() {
    for (const button of document.querySelectorAll('[data-mute]')) {
      button.hidden = !micSettings.enabled
      button.textContent = audioEngine.micActive() ? 'Mute Mic' : 'Cancel Mic'
    }
    for (const button of document.querySelectorAll('[data-stop]')) button.hidden = !activeAudio.size
  }

  function shortcuts(limit = 60, focusTile = null) {
    const query = $('shortcutFilter').value.trim().toLowerCase()
    const list = $('settingsKeyList')
    list.replaceChildren()
    const owners = new Map()
    const clips = []
    for (const p of config.pages) {
      for (const tile of p.tiles) {
        if (tile.shortcut) owners.set(tile.shortcut, (owners.get(tile.shortcut) || 0) + 1)
        const key = formatShortcutKey(tile.shortcut)
        if ((tile.label + ' ' + p.name + ' ' + key).toLowerCase().includes(query)) {
          clips.push({ tile, page: p.name, key })
        }
      }
    }
    $('settingsGlobal').checked = globalHotkeys
    const describe = ({ tile }) => {
      if (owners.get(tile.shortcut) > 1) return 'Duplicate'
      if (globalHotkeys && hotkeysFocusedOnly.includes(tile.shortcut)) return 'App only'
      return ''
    }
    clips.sort((a, b) => Number(!!describe(b)) - Number(!!describe(a)) || Number(!!b.key) - Number(!!a.key))
    const problems = clips.filter(describe).length
    $('settingsKeyStatus').textContent = problems
      ? (problems === 1 ? '1 clip has' : problems + ' clips have') +
        ' a duplicate or a key that could not register globally. Choose a different key.'
      : clips.length + (clips.length === 1 ? ' clip' : ' clips') + ' · ' +
        (globalHotkeys ? 'Global keys register when you return to Play.' : 'App-only shortcuts')
    for (const item of clips.slice(0, limit)) {
      const { tile, page, key } = item
      const row = document.createElement('button')
      row.className = 'key-line'
      const label = document.createElement('span')
      label.textContent = tile.label + ' · ' + page
      label.title = label.textContent
      const binding = document.createElement('kbd')
      const issue = describe(item)
      binding.textContent = issue ? issue + ' · ' + key : key || 'Assign…'
      binding.classList.toggle('key-issue', !!issue)
      row.append(label, binding)
      row.onclick = () => showShortcutModal(tile, () => shortcuts(limit, tile))
      list.appendChild(row)
      if (tile === focusTile) row.focus()
    }
    if (clips.length > limit) {
      const more = document.createElement('button')
      more.className = 'guide-link'
      more.textContent = 'Show more clips'
      more.onclick = () => shortcuts(limit + 60)
      list.appendChild(more)
    }
    if (focusTile && !list.contains(document.activeElement)) $('shortcutFilter').focus()
  }

  function show(section) {
    for (const button of buttons) {
      const selected = button.dataset.section === section
      button.setAttribute('aria-current', String(selected))
      $(button.getAttribute('aria-controls')).hidden = !selected
    }
    picker.value = section
    $('settingsContent').scrollTop = 0
    if (section === 'keys') shortcuts()
    if (section === 'appearance') boardUI.showDisplayOptions()
    status.textContent = 'Preferences save automatically.'
  }

  function refresh() {
    updateLiveControls()
    if (!helpModal.open) return
    const output = audioOutputSelect.selectedOptions[0]?.text || 'Default'
    const monitor = audioMonitorSelect.selectedOptions[0]?.text || 'Off'
    const route = $('settingsRoute')
    route.title = 'Output → ' + output + ' · Monitor → ' + monitor
    route.textContent = 'Output → ' + discordSetup.shortName(output) + ' · Monitor → ' + discordSetup.shortName(monitor)
    $('voiceDestination').textContent = 'Voice goes to ' + output + '. Monitor only plays clips.'
    const cable = audioDevices.cables.find(p => p.playback.deviceId === selectedSinkId)
    $('settingsCable').textContent = cable ? 'Cable selected in EZ Soundboard' :
      audioDevices.cables.length ? 'A cable is available' : 'No matching cable pair detected'
    $('settingsCableNote').textContent = cable ? 'In Discord, choose ' + cable.recording.label + ' for input. Check reception with the mic test.' :
      'The guide detects an existing VB-CABLE playback and recording pair. Local playback works without it.'
  }

  async function appInfo() {
    try {
      const info = await window.api.getAppInfo()
      $('settingsVersion').textContent = 'Version ' + info.version + ' · ' + info.edition
      $('editionUpdates').textContent = window.api.onUpdaterStatus
        ? 'Use Help → Check for Updates to check for a new version.'
        : 'Updates for the Store release are managed by Microsoft Store.'
      $('closePreference').value = info.closeAction
      $('closePreference').disabled = !info.trayAvailable
      if (!info.trayAvailable) $('closeHint').textContent = 'The tray is unavailable. Closing the window quits the app.'
    } catch {
      status.textContent = 'Could not read app preferences. Close Settings and try again.'
    }
  }

  function open(section) {
    $('setupMicDevice').appendChild(micPicker)
    $('setupMixer').appendChild(mixer)
    $('settingsDisplay').appendChild(display)
    $('rememberPage').checked = config.settings.rememberPage === true
    $('shortcutFilter').value = ''
    $('testResult').textContent = ''
    show(section)
    refresh()
    appInfo()
  }

  function close() {
    $('deviceBar').appendChild(micPicker)
    document.querySelector('.toolbar').before(mixer)
    $('displayPanel').appendChild(display)
    $('settingsKeyList').replaceChildren()
  }

  function init() {
    for (const button of buttons) {
      const section = button.dataset.section
      picker.add(new Option(button.textContent, section))
      button.onclick = () => show(section)
    }
    picker.onchange = () => show(picker.value)
    for (const button of document.querySelectorAll('[data-go]')) {
      button.onclick = () => {
        show(button.dataset.go)
        $('settingsContent').focus({ preventScroll: true })
      }
    }
    for (const button of document.querySelectorAll('[data-mute]')) button.onclick = () => setMicEnabled(false)
    for (const button of document.querySelectorAll('[data-stop]')) button.onclick = stopAll
    $('settingsRefresh').onclick = () => populateAudioDevices()
    $('settingsGlobal').onchange = () => {
      setGlobalHotkeysEnabled($('settingsGlobal').checked)
      shortcuts()
    }
    $('shortcutFilter').oninput = () => shortcuts()
    $('rememberPage').onchange = () => {
      config.settings.rememberPage = $('rememberPage').checked
      if (!config.settings.rememberPage) delete config.settings.lastPageId
      saveConfig()
    }
    $('closePreference').onchange = async () => {
      try {
        const saved = await window.api.setCloseAction($('closePreference').value)
        if (!saved) status.textContent = 'Could not save the window closing preference.'
      } catch {
        status.textContent = 'Could not update closing behavior.'
        appInfo()
      }
    }
    window.api.onCloseAction(action => { $('closePreference').value = action })
    for (const button of document.querySelectorAll('[data-transfer]')) {
      button.onclick = async () => {
        try {
          await window.api.runBoardTransfer(button.dataset.transfer)
        } catch {
          status.textContent = 'Could not start the transfer. Try the File menu.'
        }
      }
    }
    $('settingsPrivacy').onclick = async () => {
      if (!await window.api.openPrivacy()) status.textContent = 'Could not open your browser.'
    }
    $('settingsCopy').onclick = async () => {
      await window.api.copyDiagnostics()
      status.textContent = 'Diagnostic info copied to your clipboard.'
    }
  }

  return { init, open, close, refresh, updateLiveControls }
})()
