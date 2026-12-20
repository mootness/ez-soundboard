const fs = require('node:fs')
const path = require('node:path')
const asar = require('@electron/asar')
const pkg = require('../package.json')

// A minimal, explicit payload. Only the standalone edition ships electron-updater.
const files = [
  'main.js', 'preload.js', 'board-backup.js', 'board-menu.js',
  'renderer/index.html', 'renderer/styles.css', 'renderer/board-ui.js', 'renderer/editor.js', 'renderer/settings.js',
  'renderer/audio.js', 'renderer/discord-setup.js', 'renderer/app.js', 'assets/icon.png', 'LICENSE'
]

// Include only the four ZIP runtime modules, together with their licenses.
function copyZipModules(dir) {
  const crcEntry = require.resolve('buffer-crc32', { paths: [path.dirname(require.resolve('yazl'))] })
  for (const [name, sources] of Object.entries({
    yauzl: ['index.js', 'crc32.js', 'fd-slicer.js'],
    yazl: ['index.js'],
    pend: ['index.js'],
    'buffer-crc32': ['dist/index.cjs']
  })) {
    // npm can nest the CRC library under yazl when a build tool uses an older version.
    const source = name === 'buffer-crc32' ? path.resolve(path.dirname(crcEntry), '..') :
      path.dirname(require.resolve(name))
    const target = path.join(dir, 'node_modules', name)
    for (const file of ['LICENSE', 'package.json', ...sources]) {
      fs.mkdirSync(path.dirname(path.join(target, file)), { recursive: true })
      fs.copyFileSync(path.join(source, file), path.join(target, file))
    }
  }
}

async function archiveApp(work, destination) {
  const dir = path.join(work, 'app')
  for (const file of files) {
    const target = path.join(dir, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(path.join(__dirname, '..', file), target)
  }
  copyZipModules(dir)
  const { name, storeVersion: version, main, author, build: { productName } } = pkg
  fs.writeFileSync(path.join(dir, 'package.json'),
    JSON.stringify({ name, version, main, author, productName, distribution: 'store' }))
  // asar 3 returns the output stream at end(). Wait for Windows to release
  // the file before MakeAppx opens it for exclusive reading.
  const output = await asar.createPackage(dir, destination)
  if (output) await require('node:stream/promises').finished(output)
}

module.exports = { archiveApp }
