const assert = require('node:assert/strict')

// Run only in the muted fake-device smoke profile. Use a real Chromium sink
// and capture device with synthetic labels. No Discord client is involved.
async function exerciseGuide() {
  const check = (condition, reason) => { if (!condition) throw new Error(reason) }
  const $ = id => document.getElementById('guide' + id)
  const md = navigator.mediaDevices
  const enumerate = md.enumerateDevices
  const fake = (kind, d) => d.kind === kind && /fake/i.test(d.label) && !['communications', 'default'].includes(d.deviceId)
  const devices = await enumerate.call(md)
  const out = devices.find(d => fake('audiooutput', d))
  const input = devices.find(d => fake('audioinput', d))
  check(out && input, 'Synthetic input and output required')
  const playback = { kind: 'audiooutput', label: 'Speakers (VB-Audio Virtual Cable)', deviceId: out.deviceId }
  const recording = { kind: 'audioinput', label: 'CABLE Output (VB-Audio Virtual Cable)', deviceId: 'cable-rec' }
  const voice = { kind: 'audioinput', label: 'Headset microphone', deviceId: input.deviceId }
  const phones = { kind: 'audiooutput', label: 'USB Headphones', deviceId: 'absent-headset' }
  const a = { kind: 'audiooutput', label: 'CABLE-A Input (VB-Audio Cable A)', deviceId: 'a-play' }
  const b = { kind: 'audioinput', label: 'CABLE-B Output (VB-Audio Cable B)', deviceId: 'b-rec' }
  const pair = [playback, recording, voice]
  const swap = document.getElementById('swapOutputs')
  const status = id => document.getElementById(id + 'Status').textContent
  check(swap.disabled, 'Cannot swap Default with Monitor off')
  check(!discordSetup.findPairs([a, b]).length, 'Do not mix CABLE-A with B')
  check(!discordSetup.findPairs([...pair, { ...recording, deviceId: 'duplicate' }]).length, 'Reject ambiguous pair')
  const retry = () => $('Rescan').onclick()
  let visible = [playback, voice]
  md.enumerateDevices = async () => visible
  try {
    await $('Launch').onclick()
    check(!$('Missing').hidden && $('Next').disabled, 'Missing recording endpoint')
    visible = [...pair, phones, { ...recording, deviceId: 'default' }, a, b]
    await retry()
    check($('Cable').value === out.deviceId && !$('Next').disabled, 'Pair on refresh')
    check($('Mic').options.length === 2 && $('Mic').options[1].value === input.deviceId, 'Exclude virtual inputs')
    check($('Monitor').options.length === 2, 'Exclude virtual playback from Monitor')
    $('Monitor').value = phones.deviceId
    $('Next').click()
    check($('InputName').textContent === recording.label, 'Show the recording endpoint in Discord')
    $('Back').click()
    $('Cancel').click()
    check(!selectedSinkId && !monitorSinkId && !micSettings.enabled, 'No changes before Apply')

    await openSetup()
    await $('FromSetup').onclick()
    check(helpModal.classList.contains('hidden') && discordSetup.isOpen(), 'Guide from setup')
    $('Next').click()
    await $('Next').onclick()
    check(!$('Error').hidden && !selectedSinkId && !micSettings.enabled, 'Rejected monitor must leave Output alone')
    visible = pair
    await retry()
    $('Next').click()
    await $('Next').onclick()
    check(!$('Test').hidden && selectedSinkId === out.deviceId && !micSettings.enabled, 'Apply starts muted')
    check(status('output') === 'VB-CABLE' && audioOutputSelect.title.includes(playback.label) &&
      status('monitor') === 'Off' && swap.disabled, 'Bar shows the applied route and full endpoint tooltip')
    $('Chime').click()
    let signal = false
    for (let n = 0; n < 30 && !signal; n++) {
      await new Promise(r => setTimeout(r, 20))
      signal = audioEngine.levels().output > -50
    }
    check(signal, 'Guide chime reaches the synthetic cable')
    // Let the chime decay before subsequent tests sample the same output bus.
    await new Promise(r => setTimeout(r, 750))
    $('Mic').value = input.deviceId
    $('Mic').dispatchEvent(new Event('change'))
    $('Enable').click()
    for (let n = 0; n < 100 && !audioEngine.micActive(); n++) await new Promise(r => setTimeout(r, 20))
    check(audioEngine.micActive() && !$('Live').hidden && !micSettings.remember, 'Mic only on request, no opt-in change')
    check(status('input') === voice.label && micDeviceSelect.value === input.deviceId, 'Bar reflects the guided mic choice')
    check(micStatus.textContent === 'Mic live → VB-CABLE' && micStatus.title.includes(playback.label),
      'Keep cable name readable while retaining the full playback endpoint')
    visible = [playback, voice]
    await populateAudioDevices()
    check(!micSettings.enabled && !audioEngine.micActive() && $('Next').disabled && !$('Error').hidden,
      'Stop capture when the recording endpoint disappears')
    visible = pair
    await retry()
    $('Next').click()
    await $('Next').onclick()
    $('Next').click()
    check(!discordSetup.isOpen() && !micSettings.enabled, 'Finish leaves the selected route muted')
    visible = [voice]
    await populateAudioDevices()
    stopAll()
    check(!routeWarning.hidden && routeMessage.textContent.includes('disconnected'), 'Persistent unplug notice')
    visible = pair
    await populateAudioDevices()
    check(routeWarning.hidden && !micSettings.enabled, 'Reconnection clears warning without enabling voice')
    micDeviceSelect.value = ''
    micDeviceSelect.dispatchEvent(new Event('change'))
    check(!micSettings.enabled && !audioEngine.micActive() && status('input') === 'Default microphone',
      'Choosing an input while muted must not start voice')
    await openSetup('voice')
    check(document.getElementById('setupMicDevice').contains(micDeviceSelect) && micDeviceSelect.value === '',
      'Settings uses the same mic input as the bar')
    micDeviceSelect.value = input.deviceId
    micDeviceSelect.dispatchEvent(new Event('change'))
    closeSetup()
    check(document.getElementById('deviceBar').contains(micDeviceSelect) && status('input') === voice.label,
      'Settings returns the updated mic to the bar')
    check(boardUI.deviceName('Headphones (2- Arctis Pro Wireless Game) (1038:1294)').startsWith('Game · ') &&
      boardUI.deviceName('Headphones (2- Arctis Pro Wireless Chat)').startsWith('Chat · '),
      'Distinguish Game and Chat before truncation')
    const saved = await window.api.readConfig()
    check(saved.settings.audioOutputDeviceId === out.deviceId && saved.settings.mic.deviceId === input.deviceId &&
      !saved.settings.mic.enabled, 'Persist approved route only')
    return true
  } finally {
    md.enumerateDevices = enumerate
    if (micSettings.enabled) await setMicEnabled(false)
    audioOutputSelect.value = ''
    await switchOutput('main', audioOutputSelect)
    await populateAudioDevices()
  }
}

async function checkDiscord(run) {
  console.log('Testing intentionally unavailable headphones. A route warning is expected.')
  assert.equal(await run('(' + exerciseGuide.toString() + ')()'), true)
  console.log('PASS  Guided VB-CABLE detection, cancel, rejected Monitor, chime, optional voice, unplug and persistence')
}

module.exports = { checkDiscord }
