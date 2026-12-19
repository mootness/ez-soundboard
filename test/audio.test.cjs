const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Exercise the actual renderer module without speakers, a microphone or Electron.
const source = fs.readFileSync(path.join(__dirname, '../renderer/audio.js'), 'utf8')
function fakeStream(label = 'Headset microphone') {
  const track = {
    label, stopped: false,
    stop() { this.stopped = true },
    addEventListener(type, callback) { this[type] = callback }
  }
  return { getTracks: () => [track], getAudioTracks: () => [track], track }
}

function fixture(getUserMedia = async () => fakeStream()) {
  const contexts = []
  const clips = []
  const mics = []
  const node = () => ({
    connect() {}, disconnect() {}, gain: { setTargetAtTime() {} }
  })
  class AudioContext {
    constructor({ sinkId = '' }) {
      if (sinkId === 'gone') throw new Error('device unavailable')
      this.sinkId = sinkId
      this.state = 'running'
      contexts.push(this)
    }
    createGain() { return node() }
    createAnalyser() { return node() }
    createWaveShaper() { return node() }
    createDynamicsCompressor() {
      return { ...node(), threshold: {}, knee: {}, attack: {}, release: {}, ratio: {} }
    }
    createMediaStreamSource() { mics.push(this.sinkId); return node() }
    createMediaElementSource() { clips.push(this.sinkId); return node() }
    async resume() {}
    async close() { this.state = 'closed' }
    async setSinkId(id) {
      if (id === 'gone') throw new Error('device unavailable')
      this.sinkId = id
    }
  }
  class Audio {
    async play() {}
    pause() {}
    load() {}
    removeAttribute() {}
  }
  const engine = vm.runInNewContext(source + '\naudioEngine', {
    AudioContext, Audio, navigator: { mediaDevices: { getUserMedia } },
    console: { warn() {} }
  })
  return { engine, contexts, clips, mics }
}

const options = { deviceId: 'physical', noiseSuppression: true, volume: 1 }

test('local playback needs neither a virtual device nor microphone permission', async () => {
  const { engine, clips } = fixture(() => assert.fail('unexpected capture'))
  const voice = engine.play('sample.wav', 1)
  await voice.start()
  assert.deepEqual(clips, [''])
  voice.stop()
})

test('the monitor receives clips and never the microphone', async () => {
  const stream = fakeStream()
  const { engine, clips, mics } = fixture(async () => stream)
  await engine.setOutput('main', 'cable')
  await engine.setOutput('monitor', 'headphones')
  const voice = engine.play('sample.wav', 1)
  await voice.start()
  await engine.startMic(options)
  assert.deepEqual(clips, ['cable', 'headphones'])
  assert.deepEqual(mics, ['cable'])
  voice.stop()
  assert.equal(stream.track.stopped, false)
  engine.stopMic()
  assert.equal(stream.track.stopped, true)
})

test('identical output and monitor do not play a second copy', async () => {
  const { engine, clips } = fixture()
  await engine.setOutput('main', 'speakers')
  await engine.setOutput('monitor', 'speakers')
  await engine.play('test.wav', 1).start()
  assert.deepEqual(clips, ['speakers'])
})

test('a disconnected input clears the live stream and notifies the board', async () => {
  const stream = fakeStream()
  const { engine } = fixture(async () => stream)
  let ended = 0
  await engine.startMic({ ...options, onEnded: () => ended++ })
  stream.track.ended()
  assert.equal(ended, 1)
  assert.equal(engine.micActive(), false)
})
