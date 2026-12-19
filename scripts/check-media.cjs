// Optional release check. FFmpeg generates test files only. Playback and
// loudness analysis run in the production renderer using the packaged engine.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')

const codecs = {
  mp3: 'libmp3lame', wav: 'pcm_s16le', ogg: 'libvorbis', oga: 'libvorbis',
  opus: 'libopus', flac: 'flac', m4a: 'aac', aac: 'aac',
  weba: 'libopus', webm: 'libopus', mka: 'libopus', mp4: 'aac',
  m4v: 'aac', mov: 'aac', mkv: 'libopus', ogv: 'libvorbis', '3gp': 'aac'
}
const videos = {
  webm: 'libvpx', mp4: 'libx264', m4v: 'libx264', mov: 'libx264',
  mkv: 'libvpx', ogv: 'libtheora', '3gp': 'mpeg4'
}

function generateClips(temp) {
  const dir = path.join(temp, 'formats')
  fs.mkdirSync(dir)
  for (const [ext, codec] of Object.entries(codecs)) {
    const video = videos[ext]
    const args = ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.6']
    if (video) args.push('-f', 'lavfi', '-i', 'color=size=128x96:rate=12:duration=1.6', '-c:v', video)
    if (ext === 'weba') args.push('-f', 'webm')
    args.push('-c:a', codec, path.join(dir, 'Tone + 50% #1 café.' + ext))
    execFileSync('ffmpeg', args, { windowsHide: true, stdio: 'inherit' })
  }
}

// Sent to the real window, where the application owns audioEngine and measureTile.
async function playSample(file) {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const tile = { file }
  const voice = audioEngine.play(file, 1)
  try {
    await Promise.race([
      voice.start(),
      wait(3500).then(() => { throw new Error('play timeout') })
    ])
    await wait(160) // allow any previous voice and limiter tail to drain
    let peak = -Infinity
    for (let i = 0; i < 6; i++) {
      peak = Math.max(peak, audioEngine.levels().output)
      await wait(30)
    }
    await measureTile(tile)
    return { sound: peak > -55, level: tile.level?.error || tile.level?.lufs }
  } catch (error) {
    return { sound: false, error: error.message }
  } finally {
    voice.stop()
  }
}

async function checkClips(temp, run) {
  const dir = path.join(temp, 'formats')
  const extensions = await run('MEDIA_EXTS')
  assert.deepEqual(extensions.sort(), Object.keys(codecs).sort())
  const failures = []
  for (const name of fs.readdirSync(dir)) {
    const file = JSON.stringify(path.join(dir, name))
    const result = await run('(' + playSample.toString() + ')(' + file + ')')
    const ext = path.extname(name)
    const ok = result.sound && Number.isFinite(result.level)
    if (!ok) failures.push(ext)
    console.log(ext, result)
  }
  assert.deepEqual(failures, [], 'Every generated sample should play and auto-level')
}
module.exports = { generateClips, checkClips }
