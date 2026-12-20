const assert = require('node:assert/strict')

// Optional Windows hardware check. Select real output routes only in a fresh,
// muted profile. Never start a clip, connect an input or change system defaults.
async function checkCable(run) {
  const status = await run(`(async () => {
    const specific = d => d.deviceId && !['communications', 'default'].includes(d.deviceId)
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(specific)
    const playback = devices.find(d => d.kind === 'audiooutput' && /VB-Audio.*Cable/i.test(d.label))
    const recording = devices.find(d => d.kind === 'audioinput' && CABLE_RE.test(d.label))
    const other = devices.filter(d => d.kind === 'audiooutput' && !CABLE_RE.test(d.label))
    const monitor = other.find(d => /headset|headphones/i.test(d.label)) ?? other[0]
    const checks = {
      cablePlayback: !!playback, cableRecording: !!recording,
      recordingExcludedFromMicPicker: !!recording && !audioDevices.inputs.some(d => d.deviceId === recording.deviceId),
      separateMonitor: !!monitor
    }
    if (!playback || !monitor) return checks
    const $ = name => document.getElementById('guide' + name)
    await discordSetup.open()
    $('Cable').value = playback.deviceId
    $('Cable').dispatchEvent(new Event('change'))
    checks.realPair = !$('Next').disabled && audioDevices.cables.some(p =>
      p.playback.deviceId === playback.deviceId && p.recording.deviceId === recording.deviceId)
    checks.safeMonitor = !Array.from($('Monitor').options).some(o => CABLE_RE.test(o.text))
    $('Monitor').value = monitor.deviceId
    $('Next').click()
    checks.exactDiscordInput = $('InputName').textContent === recording.label
    $('Cancel').click()
    checks.cancelKeptLocal = !selectedSinkId && !monitorSinkId
    const useCable = setupStatus().rows.find(r => r.action?.label === 'Use VB-CABLE')
    checks.quickSelection = !!useCable
    await discordSetup.open()
    $('Cable').value = playback.deviceId
    $('Cable').dispatchEvent(new Event('change'))
    $('Monitor').value = monitor.deviceId
    $('Next').click()
    await $('Next').onclick()
    checks.reachedTest = !$('Test').hidden
    $('Next').click()
    const saved = (await window.api.readConfig()).settings
    checks.outputSelected = selectedSinkId === playback.deviceId && saved.audioOutputDeviceId === playback.deviceId
    checks.monitorSelected = monitorSinkId === monitor.deviceId && saved.monitorOutputDeviceId === monitor.deviceId
    checks.swapEnabled = !swapOutputsBtn.disabled
    swapOutputsBtn.click()
    const swapped = (await window.api.readConfig()).settings
    checks.swapped = audioOutputSelect.value === monitor.deviceId && audioMonitorSelect.value === playback.deviceId &&
      swapped.audioOutputDeviceId === monitor.deviceId && swapped.monitorOutputDeviceId === playback.deviceId
    swapOutputsBtn.click()
    const restored = (await window.api.readConfig()).settings
    checks.restored = restored.audioOutputDeviceId === playback.deviceId && restored.monitorOutputDeviceId === monitor.deviceId
    checks.idle = !micSettings.enabled && !audioEngine.micActive() && activeAudio.size === 0
    return checks
  })()`)
  console.log('Muted route check', status)
  assert.ok(Object.values(status).every(Boolean), 'Check that the cable and a separate output are present and enabled')
}
module.exports = { checkCable }
