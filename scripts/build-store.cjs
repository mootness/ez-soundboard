const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const pkg = require('../package.json')
const { archiveApp } = require('./store-app.cjs')
const { writeIcons } = require('./store-icons.cjs')
const { brandExecutable } = require('../brand-exe.js')

const root = path.resolve(__dirname, '..')
const previewIdentity = 'EZSoundboard.LocalPreview'

function packageVersion(version) {
  const numbers = version.split('.')
  if (numbers.length !== 3 || numbers.some(n => !/^(0|[1-9]\d*)$/.test(n) || +n > 65535) || numbers[0] === '0') {
    throw new Error('Use three numeric components for storeVersion, e.g. 1.4.0')
  }
  return version + '.0' // Microsoft Store reserves the revision
}

function identityFor(preview, env) {
  if (preview) return {
    identity: previewIdentity, publisher: 'CN=EZSoundboardPreview',
    publisherDisplayName: 'Local preview', displayName: 'EZ Soundboard Preview'
  }
  const required = ['STORE_IDENTITY_NAME', 'STORE_PUBLISHER', 'STORE_PUBLISHER_DISPLAY_NAME']
  const missing = required.filter(key => !env[key]?.trim())
  if (missing.length) throw new Error('Missing Partner Center values ' + missing.join(', ') +
    '. See docs/store.md or run npm run build:store:preview.')
  const identity = env.STORE_IDENTITY_NAME.trim()
  const publisher = env.STORE_PUBLISHER.trim()
  if (!/^[a-zA-Z0-9.-]{3,50}$/.test(identity) || !/^CN=.+/i.test(publisher) ||
      identity === previewIdentity || publisher === 'CN=EZSoundboardPreview') {
    throw new Error('Use the exact package identity name and publisher from Product identity.')
  }
  return {
    identity, publisher, publisherDisplayName: env.STORE_PUBLISHER_DISPLAY_NAME.trim(),
    displayName: env.STORE_DISPLAY_NAME?.trim() || pkg.build.productName
  }
}

function manifest(identity) {
  const values = { ...identity, version: packageVersion(pkg.storeVersion) }
  const xml = fs.readFileSync(path.join(root, 'store/AppxManifest.xml'), 'utf8')
  return xml.replace(/{{(\w+)}}/g, (_, name) => {
    if (!values[name]) throw new Error('Missing manifest field ' + name)
    return values[name].replaceAll('&', '&amp;').replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  })
}

function findSdk() {
  const bin = path.join(process.env['ProgramFiles(x86)'], 'Windows Kits', '10', 'bin')
  if (fs.existsSync(bin)) {
    const versions = fs.readdirSync(bin).filter(s => /^10\.0\.\d+\.\d+$/.test(s))
    versions.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    for (const version of versions) {
      const exe = path.join(bin, version, 'x64', 'makeappx.exe')
      if (fs.existsSync(exe)) return exe
    }
  }
  throw new Error('Install the Windows SDK with the x64 MSIX packaging tools (MakeAppx.exe).')
}

async function build(preview) {
  const identity = identityFor(preview, process.env)
  const xml = manifest(identity)
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Use Windows with x64 Node.js.')
  const makeAppx = findSdk()
  const electron = require('electron')
  const runtime = path.dirname(electron)
  const version = fs.readFileSync(path.join(runtime, 'version'), 'utf8').trim()
  if (version !== pkg.devDependencies.electron) throw new Error('Electron runtime mismatch. Run npm ci.')
  const exe = fs.readFileSync(electron)
  if (exe.readUInt16LE(exe.readUInt32LE(0x3c) + 4) !== 0x8664) throw new Error('Expected x64 Electron.')
  const out = path.join(root, 'dist', 'store')
  fs.mkdirSync(out, { recursive: true })
  const work = fs.mkdtempSync(path.join(out, 'stage-'))
  const stage = path.join(work, 'package')
  const app = path.join(stage, 'app')
  const suffix = preview ? '-PREVIEW' : ''
  const target = path.join(out, 'EZ-Soundboard-' + pkg.storeVersion + '-x64' + suffix + '.msix')
  try {
    fs.cpSync(runtime, app, { recursive: true, filter: file => path.basename(file) !== 'default_app.asar' })
    const productName = pkg.build.productName
    const branded = path.join(app, productName + '.exe')
    fs.renameSync(path.join(app, 'electron.exe'), branded)
    const ico = writeIcons(path.join(stage, 'Assets'))
    brandExecutable(branded, {
      productFilename: productName, productName, version: pkg.storeVersion,
      companyName: identity.publisherDisplayName, copyright: pkg.build.copyright
    }, ico)
    await archiveApp(work, path.join(app, 'resources', 'app.asar'))
    fs.writeFileSync(path.join(stage, 'AppxManifest.xml'), xml)
    execFileSync(makeAppx, ['pack', '/d', stage, '/p', target, '/o'], { stdio: 'inherit', windowsHide: true })
    console.log(preview ? 'Unsigned preview for inspection only. Do not install or submit.' :
      'Unsigned package for Partner Center review. Nothing uploaded.')
    console.log(target)
  } finally {
    if (path.dirname(work) === out && path.basename(work).startsWith('stage-')) {
      fs.rmSync(work, { recursive: true, maxRetries: 4, retryDelay: 250 })
    }
  }
}

if (require.main === module) {
  build(process.argv.includes('--preview')).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
module.exports = { identityFor, manifest, packageVersion }
