const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')

// Only called with Chromium's synthetic audio devices and a disposable profile.
async function checkPrivacy({ page, run, profile, window, wav }) {
  const file = path.join(profile, 'soundboard.json')
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'))
  async function reload() {
    const loaded = once(page, 'did-finish-load')
    page.reload()
    await loaded
    await run(`(async () => {
      while (startingUp || switchingRoute || (micSettings.enabled && !audioEngine.micActive())) {
        await new Promise(r => setTimeout(r, 20))
      }
    })()`)
  }
  const state = () => run('[audioEngine.micActive(), micEnabledBox.checked, micRememberBox.checked]')
  await run('setMicEnabled(true)')
  assert.deepEqual(await state(), [true, true, false])
  assert.match(await run('micStatus.textContent'), /Mic live.*fake/i)
  await run('stopAllBtn.click()')
  assert.match(await run('infoText.textContent'), /Click Mic to mute/)
  assert.equal(await run('audioEngine.micActive()'), true)
  await run('saveConfig()')
  assert.equal(read().settings.mic.enabled, false)
  const originalSize = window.getSize()
  try {
    for (const width of [480, 541, 651, 831]) {
      window.setSize(width, 420)
      await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))')
      assert.equal(await run(`micLabel.textContent === 'Mic live' && micLabel.offsetWidth > 0 &&
        micStatus.offsetWidth > 0 && stopAllBtn.getBoundingClientRect().right <= innerWidth &&
        document.querySelector('.header-center').getBoundingClientRect().right <=
          document.querySelector('.header-right').getBoundingClientRect().left`), true, 'Live header at ' + width)
    }
  } finally {
    window.setSize(...originalSize)
  }
  await reload()
  assert.deepEqual(await state(), [false, false, false])
  // A previous build persisted enabled without asking for startup consent.
  const old = read()
  old.settings.mic.enabled = true
  delete old.settings.mic.remember
  fs.writeFileSync(file, JSON.stringify(old))
  await reload()
  assert.deepEqual(await state(), [false, false, false])
  assert.equal(read().settings.mic.enabled, false)
  console.log('PASS  Default and legacy startup mute, live destination, Stop Clips and narrow windows')

  await run('micRememberBox.click(); saveConfig()')
  assert.deepEqual(await state(), [false, false, true])
  await run('setMicEnabled(true)')
  await run('saveConfig()')
  assert.equal(read().settings.mic.enabled, true)
  await reload()
  assert.deepEqual(await state(), [true, true, true])
  await run('micRememberBox.click(); saveConfig()')
  assert.deepEqual(await state(), [true, true, false])
  assert.equal(read().settings.mic.enabled, false)
  await reload()
  assert.deepEqual(await state(), [false, false, false])

  await run('micRememberBox.click(); setMicEnabled(true)')
  page.send('mic:mute')
  await run(`(async () => {
    while (micSettings.enabled) await new Promise(r => setTimeout(r, 20))
    await saveConfig()
  })()`)
  await reload()
  assert.deepEqual(await state(), [false, false, true])
  assert.equal(await run('micStatus.textContent'), '')
  console.log('PASS  Opt-in resumes a confirmed output. Opt-out and tray mute prevent restart')

  // Withdraw consent while a startup capture request is waiting for permission.
  assert.deepEqual(await run(`(async () => {
    const devices = navigator.mediaDevices
    const getMedia = devices.getUserMedia
    let release
    devices.getUserMedia = options => new Promise(resolve => {
      release = () => resolve(getMedia.call(devices, options))
    })
    try {
      const request = setMicEnabled(true, true)
      const pending = micBtn.classList.contains('pending') && !micBtn.classList.contains('active')
      micRememberBox.click()
      release()
      await request
      await saveConfig()
      return [pending, audioEngine.micActive(), micSettings.enabled, micSettings.remember]
    } finally {
      devices.getUserMedia = getMedia
    }
  })()`), [true, false, false, false])
  assert.equal(read().settings.mic.enabled, false)
  const output = await run('selectedSinkId')
  await run("audioOutputSelect.value = ''; switchOutput('main', audioOutputSelect)")
  await run('micRememberBox.click(); setMicEnabled(true)')
  assert.deepEqual(await state(), [true, true, true])
  await run('saveConfig()')
  assert.equal(read().settings.mic.enabled, false)
  await reload()
  assert.deepEqual(await state(), [false, false, true])
  await run(`micRememberBox.click(); audioOutputSelect.value = ${JSON.stringify(output)}; switchOutput('main', audioOutputSelect)`)
  console.log('PASS  Withdrawal cancels a pending restart. Default Output never resumes capture')

  // Swap with a simulated live mic and a clip, then reopen the saved route.
  const monitor = await run(`audioDevices.outputs.find(d =>
    /fake/i.test(d.label) && isFixedOutput(d.deviceId) && d.deviceId !== selectedSinkId)?.deviceId`)
  assert.ok(monitor, 'A second synthetic output is required')
  await run(`audioMonitorSelect.value = ${JSON.stringify(monitor)}; switchOutput('monitor', audioMonitorSelect)`)
  await run('micRememberBox.click(); setMicEnabled(true)')
  assert.deepEqual(await state(), [true, true, true])
  assert.equal(await run(`(async () => {
    playOrStopTile({ id: 'test-swap', label: 'Test', file: ${JSON.stringify(wav)}, level: { error: true } })
    if (!activeAudio.size || swapOutputsBtn.disabled) return false
    swapOutputsBtn.click()
    while (switchingRoute) await new Promise(r => setTimeout(r, 10))
    return !activeAudio.size && !audioEngine.micActive() && !micSettings.enabled
  })()`), true, 'Swapping stops clips and live voice')
  await reload()
  assert.deepEqual(await state(), [false, false, true])
  assert.deepEqual(await run('[audioOutputSelect.value, audioMonitorSelect.value]'), [monitor, output])
  await run(`(async () => {
    micRememberBox.click()
    swapOutputsBtn.click()
    while (switchingRoute) await new Promise(r => setTimeout(r, 10))
    audioMonitorSelect.value = ''
    await switchOutput('monitor', audioMonitorSelect)
  })()`)
  assert.deepEqual(await run('[selectedSinkId, monitorSinkId]'), [output, ''])
  console.log('PASS  Device bar swap stops clips and voice, saves both devices and stays muted on restart')
}

module.exports = { checkPrivacy }
