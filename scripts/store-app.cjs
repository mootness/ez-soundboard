const fs = require('node:fs')
const path = require('node:path')
const asar = require('@electron/asar')
const pkg = require('../package.json')

// A minimal, explicit payload. Only the standalone edition ships electron-updater.
const files = [
  'main.js', 'preload.js', 'renderer/index.html', 'renderer/styles.css',
  'renderer/audio.js', 'renderer/app.js', 'assets/icon.png', 'LICENSE'
]

async function archiveApp(work, destination) {
  const dir = path.join(work, 'app')
  for (const file of files) {
    const target = path.join(dir, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.copyFileSync(path.join(__dirname, '..', file), target)
  }
  const { name, storeVersion: version, main, author, build: { productName } } = pkg
  fs.writeFileSync(path.join(dir, 'package.json'),
    JSON.stringify({ name, version, main, author, productName, distribution: 'store' }))
  // asar 3 returns the output stream at end(). Wait for Windows to release
  // the file before MakeAppx opens it for exclusive reading.
  const output = await asar.createPackage(dir, destination)
  if (output) await require('node:stream/promises').finished(output)
}

module.exports = { archiveApp }
