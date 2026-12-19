const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { app, Menu, globalShortcut, shell } = require('electron')
const temp = process.argv[2]
const mode = process.argv[3]
assert.ok(['--store-preview', '--store-archive', '--store-relaunch'].includes(mode))
const preview = mode === '--store-preview'
const profile = path.join(temp, preview ? 'EZ Soundboard Store Preview' : 'EZ Soundboard Store')
assert.equal(path.dirname(temp), path.resolve(__dirname, '../dist'))
assert.match(path.basename(temp), /^smoke-\w+$/)
app.setPath('appData', temp)
app.setPath('userData', temp)
app.setPath('sessionData', temp)
app.disableHardwareAcceleration()
app.commandLine.appendSwitch('mute-audio')
const cable = process.argv.includes('--cable')
if (!cable) app.commandLine.appendSwitch('use-fake-device-for-media-stream')
process.env.EZ_SMOKE_TEST = '1'

// One second of mono 16-bit PCM. Verify signal after the Web Audio graph,
// even when the computer is muted or the file name contains URL delimiters.
function tone() {
  const rate = 44100
  const wav = Buffer.alloc(44 + rate * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  for (let i = 0; i < rate; i++) wav.writeInt16LE(Math.sin(i * 880 * Math.PI / rate) * 4000, 44 + i * 2)
  return wav
}

function fail(error) {
  console.error(error)
  app.exit(1)
}
const formats = fs.existsSync(path.join(temp, 'formats'))
setTimeout(() => fail('Smoke test timed out'), formats ? 95000 : 30000)
process.on('uncaughtException', fail)
process.on('unhandledRejection', fail)

app.on('browser-window-created', (_, window) => {
  const page = window.webContents
  page.setAudioMuted(true)
  page.setBackgroundThrottling(false)
  page.on('console-message', details => {
    if (['warning', 'error'].includes(details.level)) console.warn(details.message)
  })
  page.on('did-fail-load', (_, code, message) => fail([code, message]))
  page.once('did-finish-load', async () => {
    const run = js => page.executeJavaScript(js, true)
    const prefs = page.getLastWebPreferences()
    assert.equal(prefs.webSecurity, true)
    assert.equal(prefs.sandbox, true)
    assert.equal(prefs.nodeIntegration, false)
    assert.equal(prefs.contextIsolation, true)
    assert.equal(window.isVisible(), false)
    const help = Menu.getApplicationMenu().items.find(item => item.label === 'Help')
    assert.deepEqual(help.submenu.items.filter(item => item.label).map(item => item.label),
      ['Copy Diagnostic Info', 'Audio Setup', 'Privacy Policy'])
    const openExternal = shell.openExternal
    let policy
    try {
      shell.openExternal = async url => { policy = url }
      help.submenu.items.find(item => item.label === 'Privacy Policy').click()
      assert.equal(policy, 'https://github.com/mootness/ez-soundboard/blob/feature/microsoft-store/docs/privacy.md')
    } finally {
      shell.openExternal = openExternal
    }
    assert.equal(await run("typeof window.api.updaterCheck === 'undefined' && !document.getElementById('updateBar')"), true)
    assert.equal(await run('isSecureContext && !!navigator.mediaDevices && typeof require === "undefined"'), true)
    await run(`(async () => {
      while (!document.querySelector('#tileGrid > *') || switchingRoute || startingUp)
        await new Promise(r => setTimeout(r, 50))
      await openSetup()
    })()`)
    assert.equal(await run("!!document.querySelector('#setupDevices #audioOutputSelect') && !micSettings.enabled && !micRememberBox.checked"), true)
    await run('closeSetup()')
    assert.equal(await run("!!document.querySelector('.toolbar #audioOutputSelect')"), true)
    console.log('PASS  Isolated profile, Store menu, sandbox, audio setup and default mic state')
    if (mode === '--store-relaunch') {
      assert.deepEqual(await run('[getPage().name, getTileBySlot(5).label, masterVolume, globalHotkeys, micSettings.enabled]'),
        ['Favourites', 'Clap', 1.6, false, false])
      console.log('PASS  A fresh Electron process reopened the previous board and respected mute')
      await require('./check-backups.cjs').checkBackups({ temp, profile, page, run, tone })
      fs.writeFileSync(path.join(temp, mode + '-passed'), '')
      app.quit()
      return
    }
    if (cable) {
      await require('./check-cable.cjs').checkCable(run)
      fs.writeFileSync(path.join(temp, mode + '-passed'), '')
      app.quit()
      return
    }
    const wav = path.join(temp, 'Clip #1 + 50% café.wav')
    fs.writeFileSync(wav, tone())
    const file = JSON.stringify(wav)
    const db = await run(`(async () => {
      const voice = audioEngine.play(${file}, 1)
      try {
        await voice.start()
        for (let i = 0; i < 30; i++) {
          const level = audioEngine.levels().output
          if (level > -50) return level
          await new Promise(r => setTimeout(r, 25))
        }
      } finally { voice.stop() }
    })()`)
    assert.ok(db > -50 && db < 0, 'Missing output signal at ' + db + ' dBFS')
    console.log('PASS  WAV playback through the limiter and meter at ' + db.toFixed(1) + ' dBFS')
    if (formats) await require('./check-media.cjs').checkClips(temp, run)
    const output = await run("audioDevices.outputs.find(d => /fake/i.test(d.label) && d.deviceId !== 'communications')?.deviceId")
    assert.ok(output, 'Chromium did not supply a synthetic audio output')
    await run(`audioOutputSelect.value = ${JSON.stringify(output)}; switchOutput('main', audioOutputSelect)`)
    assert.equal(await run('selectedSinkId'), output, await run('infoText.textContent'))
    assert.equal(await run('(async () => (await window.api.readConfig()).settings.audioOutputDeviceId)()'), output)
    console.log('PASS  Synthetic output selected and saved using AudioContext.setSinkId')
    const fake = await run("audioDevices.inputs.find(d => /fake/i.test(d.label))?.deviceId")
    assert.ok(fake, 'Chromium did not supply a synthetic audio input')
    await run(`micSettings.deviceId = ${JSON.stringify(fake)}; setMicEnabled(true)`)
    assert.equal(await run('audioEngine.micActive()'), true, await run('infoText.textContent'))
    page.send('mic:mute')
    await run(`(async () => {
      while (micSettings.enabled) await new Promise(r => setTimeout(r, 25))
    })()`)
    assert.equal(await run('audioEngine.micActive()'), false)
    console.log('PASS  Synthetic microphone connected and muted over the tray channel')
    if (!formats) await require('./check-privacy.cjs').checkPrivacy({ page, run, profile, window })
    const accelerator = 'Control+Alt+Shift+F24'
    const binding = [{ shortcut: accelerator, accelerator }]
    assert.deepEqual(await run(`window.api.setGlobalHotkeys(${JSON.stringify(binding)}, true)`), [])
    assert.equal(globalShortcut.isRegistered(accelerator), true)
    await run(`window.api.setGlobalHotkeys(${JSON.stringify(binding)}, false)`)
    assert.equal(globalShortcut.isRegistered(accelerator), false)
    console.log('PASS  Windows global shortcut registered and released')
    await run('saveConfig()')
    assert.ok(fs.existsSync(path.join(profile, 'soundboard.json')))
    assert.equal(fs.existsSync(path.join(profile, 'updater.log')), false)
    if (!formats) await require('./check-board.cjs').checkBoard({ page, run, profile, tone })
    fs.writeFileSync(path.join(temp, mode + '-passed'), '')
    app.quit()
  })
})
require(preview ? '../main.js' : path.join(temp, 'app.asar', 'main.js'))
