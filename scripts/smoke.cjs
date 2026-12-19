// Test the Store payload or the built GitHub app archive with a throwaway profile.
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { archiveApp } = require('./store-app.cjs')

async function run() {
  const dist = path.resolve(__dirname, '../dist')
  fs.mkdirSync(dist, { recursive: true })
  const temp = fs.mkdtempSync(path.join(dist, 'smoke-'))
  const archive = path.join(temp, 'app.asar')
  const github = process.argv.includes('--github')
  if (github) {
    const version = require('../package.json').version
    fs.copyFileSync(path.join(dist, 'github-' + version, 'win-unpacked/resources/app.asar'), archive)
  } else await archiveApp(temp, archive)
  const cable = process.argv.includes('--cable')
  const formats = process.argv.includes('--formats')
  if (formats) require('./check-media.cjs').generateClips(temp)
  const modes = github ? ['--github-archive', '--github-relaunch'] :
    formats || cable ? ['--store-archive'] : ['--store-preview', '--store-archive', '--store-relaunch']
  for (const mode of modes) {
    console.log('Testing ' + mode.slice(2))
    const args = [path.join(__dirname, 'smoke-window.cjs'), temp, mode]
    if (mode === '--github-relaunch') args.push('--updated')
    if (cable) args.push('--cable')
    const result = spawnSync(require('electron'), args, {
      stdio: 'inherit', windowsHide: true, timeout: formats ? 110000 : 45000
    })
    if (result.error) throw result.error
    if (result.status !== 0 || !fs.existsSync(path.join(temp, mode + '-passed'))) {
      throw new Error('Electron smoke test failed')
    }
  }
  if (path.dirname(temp) === dist && path.basename(temp).startsWith('smoke-')) {
    fs.rmSync(temp, { recursive: true, maxRetries: 5, retryDelay: 300 })
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
