// The guide changes only this app's routes. Discord and Windows stay user-controlled.
const discordSetup = (() => {
  const byId = id => document.getElementById('guide' + id)
  const dialog = document.getElementById('discordGuide')
  const cable = byId('Cable')
  const monitor = byId('Monitor')
  const mic = byId('Mic')
  const next = byId('Next')
  const body = dialog.querySelector('.guide-body')
  const panels = ['Devices', 'Discord', 'Test'].map(byId)
  let step, listed, applying = false, guideCapture = false
  let frame

  // Match the two endpoints of the same cable, even when Windows calls the
  // playback side "Speakers". Never guess between indistinguishable pairs.
  function cableKey(label) {
    const model = label.match(/\bVB-Audio (Virtual Cable|Hi-Fi Cable|Cable [A-D])\b/i)
    if (model) return model[1].toLowerCase()
    const generic = label.match(/^CABLE(?:-([A-D]))? (?:Input|Output)\b/i)
    if (generic) return generic[1] ? 'cable ' + generic[1].toLowerCase() : 'virtual cable'
    return null
  }

  function specific(d) {
    return d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'
  }

  // The footer may have room for only the model. Keep the full Windows
  // endpoint name in the picker, tooltip and Discord instructions.
  function shortName(label) {
    const key = cableKey(label)
    if (key === 'virtual cable') return 'VB-CABLE'
    if (key === 'hi-fi cable') return 'Hi-Fi Cable'
    return key ? 'CABLE-' + key.slice(-1).toUpperCase() : label
  }

  function findPairs(devices) {
    const endpoints = devices.filter(d => specific(d) && cableKey(d.label))
    const pairs = []
    for (const playback of endpoints.filter(d => d.kind === 'audiooutput')) {
      const same = endpoints.filter(d => cableKey(d.label) === cableKey(playback.label))
      const inputs = same.filter(d => d.kind === 'audioinput')
      if (inputs.length === 1 && same.filter(d => d.kind === 'audiooutput').length === 1) {
        pairs.push({ playback, recording: inputs[0] })
      }
    }
    return pairs
  }

  const currentPair = () => audioDevices.cables.find(p => p.playback.deviceId === cable.value)

  function options(select, devices, preferred, empty) {
    const items = devices.map(d => new Option(d.label, d.deviceId))
    if (empty) items.unshift(new Option(empty, ''))
    select.replaceChildren(...items)
    if (devices.some(d => d.deviceId === preferred)) select.value = preferred
  }

  function devicesChanged() {
    const first = !listed
    const previousPair = listed?.cables.find(p => p.playback.deviceId === cable.value)
    const previousMonitor = monitor.value
    const previousMic = mic.value
    listed = audioDevices
    const available = listed.cables.map(p => p.playback)
    const headphones = listed.outputs.filter(d => specific(d) && d.label && !CABLE_RE.test(d.label))
    const inputs = listed.inputs.filter(d => d.label)
    const suggested = headphones.find(d => d.deviceId === monitorSinkId) ||
      headphones.find(d => /headphone|headset|earbud/i.test(d.label))
    options(cable, available, first ? selectedSinkId : cable.value,
      available.length > 1 ? 'Choose a cable' : '')
    options(monitor, headphones, first ? suggested?.deviceId : previousMonitor, 'Off — no local copy')
    options(mic, inputs, first ? micSettings.deviceId : previousMic,
      inputs.length ? 'Choose your microphone' : 'No physical microphone detected')
    if (first && !mic.value && inputs.length === 1) mic.value = inputs[0].deviceId

    byId('Choices').hidden = !available.length
    byId('Missing').hidden = !!available.length
    byId('Detection').textContent = available.length ? 'VB-CABLE detected' : 'No complete VB-CABLE pair found'
    if (!first && !applying) {
      const pair = currentPair()
      const lostCable = previousPair && (previousPair.playback.deviceId !== pair?.playback.deviceId ||
        previousPair.recording.deviceId !== pair?.recording.deviceId)
      if (lostCable || previousMonitor !== monitor.value) {
        if (step === 2 && micSettings.enabled) setMicEnabled(false)
        show(0)
        message('A device changed. Check the selections before continuing.')
      } else if (step === 1) describeDiscord()
    }
  }

  function message(text) {
    byId('Error').textContent = text
    byId('Error').hidden = !text
    if (text) byId('Error').scrollIntoView({ block: 'nearest' })
  }

  function describeDiscord() {
    const pair = currentPair()
    if (!pair) return
    byId('InputName').textContent = pair.recording.label
    byId('Headphones').textContent = monitor.value ? monitor.selectedOptions[0].text : 'Your usual headphones or speakers'
  }

  function refresh() {
    if (!dialog.open) return
    if (listed !== audioDevices) devicesChanged()
    const live = audioEngine.micActive()
    byId('Live').hidden = !micSettings.enabled
    byId('LiveText').textContent = live ? 'Mic live · stays on in the tray' : 'Waiting for microphone access…'
    byId('Mute').textContent = live ? 'Mute Mic' : 'Cancel request'
    byId('VoiceState').textContent = live ? 'Live' : micSettings.enabled ? 'Starting…' : 'Mic off'
    byId('VoiceNote').textContent = micIssue || (!listed.inputs.some(d => d.label)
      ? 'No physical microphone detected. Check your device and Windows microphone access, or continue with clips only.'
      : micSettings.remember
        ? 'Remember microphone state is on. Mute before quitting to start muted.'
        : 'Mic starts off next time. Only turn it on here if your voice isn’t already routed to the cable.')
    byId('Enable').hidden = micSettings.enabled
    byId('MeterLabel').hidden = !micSettings.enabled
    mic.disabled = micSettings.enabled || mic.options.length < 2
    byId('Enable').disabled = !mic.value || micSettings.enabled || !routeReady()
    byId('Chime').disabled = !routeReady()
    byId('Back').disabled = applying
    byId('Cancel').disabled = applying
    next.disabled = applying || (step !== 2 && !currentPair())
    next.hidden = step === 0 && !listed.cables.length
  }

  function routeReady() {
    return step === 2 && !switchingRoute && currentPair()?.playback.deviceId === selectedSinkId
  }

  function meters() {
    if (!dialog.open || step !== 2) return
    const levels = audioEngine.levels()
    setMeter(byId('MicLevel'), levels.mic)
    setMeter(byId('MixLevel'), levels.output)
    frame = requestAnimationFrame(meters)
  }

  function show(index) {
    step = index
    panels.forEach((panel, i) => { panel.hidden = i !== step })
    dialog.querySelectorAll('.guide-steps span').forEach((bar, i) => bar.classList.toggle('done', i <= step))
    byId('Count').textContent = (index + 1) + ' of 3'
    byId('Heading').textContent = ['Choose your devices', 'Connect Discord', 'Test your sound'][index]
    byId('Back').hidden = step !== 1
    byId('Cancel').hidden = step === 2
    byId('Help').open = false
    next.textContent = ['Continue', 'Apply routing', 'Finish'][index]
    if (step === 1) describeDiscord()
    message('')
    refresh()
    body.scrollTop = 0
    byId('Heading').focus({ preventScroll: true })
    cancelAnimationFrame(frame)
    if (step === 2) meters()
  }

  async function open() {
    if (startingUp || switchingRoute || transferDialog.open || removeDialog.open || clipEditor.isOpen || dialog.open ||
        !shortcutModal.classList.contains('hidden') || !renameModal.classList.contains('hidden')) return
    if (!helpModal.classList.contains('hidden')) closeSetup()
    listed = null
    guideCapture = false
    dialog.showModal()
    show(0)
    await populateAudioDevices()
  }

  // Nothing is persisted before Apply. Switch Monitor first so a rejected
  // headset cannot redirect clips. Restore it if the main output fails.
  async function apply() {
    const pair = currentPair()
    if (!pair || switchingRoute || applying) return
    const target = pair.playback.deviceId
    const headphones = monitor.value
    const oldMonitor = monitorSinkId
    applying = true
    next.textContent = 'Connecting…'
    refresh()
    setSwitchingRoute(true)
    let error = ''
    try {
      stopAll()
      if (micSettings.enabled) await setMicEnabled(false)
      if (!await audioEngine.setOutput('monitor', headphones || null)) {
        error = 'Could not connect your headphones. Select another device or turn monitoring off.'
      } else if (!await audioEngine.setOutput('main', target)) {
        error = 'Could not connect to VB-CABLE. Check the device in Windows and retry.'
        if (!await audioEngine.setOutput('monitor', oldMonitor || null)) {
          await audioEngine.setOutput('monitor', null)
          recordRoute('monitor', '', true)
          await saveConfig()
          error += ' The previous Monitor is unavailable and has been turned off.'
        }
      } else {
        recordRoute('main', target)
        recordRoute('monitor', headphones)
        if (!await saveConfig()) error = 'Routing changed for this session but could not be saved. Check storage and retry.'
      }
    } finally {
      setSwitchingRoute(false)
      await populateAudioDevices()
      applying = false
    }
    if (!dialog.open) return
    if (error || currentPair()?.recording.deviceId !== pair.recording.deviceId || headphones !== monitor.value) {
      show(0)
      message(error || 'A device disconnected. Check the selections and try again.')
      return
    }
    byId('Saved').textContent = 'Routing saved. Discord input should be ' + pair.recording.label + '.'
    setInfo('VB-CABLE selected. Check the mix in Discord.')
    show(2)
  }

  function stopGuideCapture() {
    if (guideCapture && micSettings.enabled) setMicEnabled(false)
    guideCapture = false
  }

  function close(finish = false) {
    if (applying) return
    if (!finish || !audioEngine.micActive()) stopGuideCapture()
    cancelAnimationFrame(frame)
    dialog.close()
  }

  byId('Launch').onclick = byId('FromSetup').onclick = open
  byId('Manual').onclick = () => { close(); openSetup() }
  byId('Rescan').onclick = () => populateAudioDevices()
  cable.onchange = mic.onchange = refresh
  byId('Cancel').onclick = () => close()
  byId('Back').onclick = () => show(0)
  byId('Change').onclick = () => { stopGuideCapture(); show(0) }
  byId('Mute').onclick = () => setMicEnabled(false)
  byId('Enable').onclick = () => {
    if (!routeReady() || micSettings.enabled || !listed.inputs.some(d => d.deviceId === mic.value)) return
    guideCapture = true
    micSettings.deviceId = micDeviceSelect.value = mic.value
    setMicEnabled(true)
  }
  byId('Chime').onclick = () => {
    if (routeReady()) audioEngine.playTestTone({ outputOnly: true })
  }
  next.onclick = () => {
    if (next.disabled) return
    if (step === 0) show(1)
    else if (step === 1) return apply()
    else close(true)
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); close() })

  return { open, isOpen: () => dialog.open, findPairs, shortName, refresh }
})()
