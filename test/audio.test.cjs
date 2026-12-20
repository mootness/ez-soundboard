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
  const tones = []
  const mics = []
  const node = () => ({
    connect() {}, disconnect() {}, gain: { setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }
  })
  class AudioContext {
    constructor({ sinkId = '' }) {
      if (sinkId === 'gone') throw new Error('device unavailable')
      this.sinkId = sinkId
      this.state = 'running'
      contexts.push(this)
    }
    createGain() { return node() }
    createOscillator() {
      return { ...node(), frequency: {}, start: () => tones.push(this.sinkId), stop() {} }
    }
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
  return { engine, contexts, clips, mics, tones }
}

const options = { deviceId: 'physical', noiseSuppression: true, volume: 1 }

test('Discord chime skips Monitor while the regular setup chime checks both devices', async () => {
  const { engine, tones } = fixture()
  await engine.setOutput('main', 'cable')
  await engine.setOutput('monitor', 'phones')
  engine.playTestTone({ outputOnly: true })
  assert.deepEqual(tones, ['cable', 'cable'])
  tones.length = 0
  engine.playTestTone()
  assert.deepEqual(tones, ['cable', 'cable', 'phones', 'phones'])
})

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

test('Monitor returns to the selected headphones after Output temporarily matches it', async () => {
  const { engine, clips } = fixture()
  await engine.setOutput('monitor', 'headphones')
  await engine.setOutput('main', 'headphones')
  await engine.setOutput('main', 'cable')
  await engine.play('test.wav', 1).start()
  assert.deepEqual(clips, ['cable', 'headphones'])
})

test('swapping two outputs stops live voice and sends the next mic only to the new main output', async () => {
  const first = fakeStream()
  const second = fakeStream()
  const streams = [first, second]
  const { engine, clips, mics, contexts, tones } = fixture(async () => streams.shift())
  await engine.setOutput('main', 'cable')
  await engine.setOutput('monitor', 'phones')
  await engine.startMic(options)
  assert.equal(engine.swapOutputs(), true)
  assert.equal(engine.micActive(), false)
  assert.equal(first.track.stopped, true)
  engine.playTestTone({ outputOnly: true })
  assert.deepEqual(tones, ['phones', 'phones'])
  await engine.startMic(options)
  assert.deepEqual(mics, ['cable', 'phones'])
  await engine.play('test.wav', 1).start()
  assert.equal(engine.swapOutputs(), true)
  assert.equal(second.track.stopped, true)
  await engine.play('test.wav', 1).start()
  assert.deepEqual(clips, ['phones', 'cable', 'cable', 'phones'])
  assert.equal(contexts.length, 2)
})

test('swap needs two distinct explicit, working playback devices', async () => {
  const { engine, contexts, clips } = fixture()
  await engine.setOutput('monitor', 'phones')
  assert.equal(engine.swapOutputs(), false)
  await engine.setOutput('main', 'communications')
  assert.equal(engine.swapOutputs(), false)
  await engine.setOutput('main', 'phones')
  assert.equal(engine.swapOutputs(), false)
  await engine.setOutput('main', 'cable')
  contexts[0].sinkId = 'unexpected'
  assert.equal(engine.swapOutputs(), false)
  contexts[0].sinkId = 'phones'
  await contexts[0].close()
  assert.equal(engine.swapOutputs(), false)
  await engine.setOutput('monitor', null)
  assert.equal(engine.swapOutputs(), false)
  await engine.play('test.wav', 1).start()
  assert.deepEqual(clips, ['cable'])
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

test('mute during permission prompt discards the stream even before it exists', async () => {
  const stream = fakeStream()
  const request = Promise.withResolvers()
  const { engine, mics } = fixture(() => request.promise)
  const starting = engine.startMic(options)
  engine.stopMic()
  request.resolve(stream)
  assert.equal(await starting, null)
  assert.equal(engine.micActive(), false)
  assert.equal(stream.track.stopped, true)
  assert.deepEqual(mics, [])
})

test('an obsolete input choice cannot replace or stop a newer microphone', async () => {
  const stale = fakeStream('First')
  const latest = fakeStream('Second')
  const request = Promise.withResolvers()
  const { engine, mics } = fixture(({ audio }) =>
    audio.deviceId.exact === 'first' ? request.promise : Promise.resolve(latest))
  const first = engine.startMic({ ...options, deviceId: 'first' })
  await engine.startMic(options)
  request.resolve(stale)
  assert.equal(await first, null)
  assert.equal(stale.track.stopped, true)
  assert.equal(latest.track.stopped, false)
  assert.equal(engine.micActive(), true)
  assert.equal(mics.length, 1)
})

test('a failed first output is reported before any mic connects', async () => {
  const { engine, mics } = fixture()
  assert.equal(await engine.setOutput('main', 'gone'), false)
  assert.deepEqual(mics, [])
})

test('switching stops capture and a rejected device leaves the last clip route intact', async () => {
  const stream = fakeStream()
  const { engine, clips } = fixture(async () => stream)
  await engine.setOutput('main', 'cable')
  await engine.startMic(options)
  assert.equal(await engine.setOutput('main', 'gone'), false)
  assert.equal(stream.track.stopped, true)
  assert.equal(engine.micActive(), false)
  await engine.play('test.wav', 1).start()
  assert.deepEqual(clips, ['cable'])
})

test('feedback protection rejects the cable as a mic before connecting the graph', async () => {
  const stream = fakeStream('CABLE Output')
  const { engine, mics } = fixture(async () => stream)
  await assert.rejects(engine.startMic({ ...options, allowInput: () => false }), /physical microphone/)
  assert.equal(stream.track.stopped, true)
  assert.deepEqual(mics, [])
})
