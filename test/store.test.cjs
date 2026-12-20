const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const asar = require('@electron/asar')
const pkg = require('../package.json')
const { archiveApp } = require('../scripts/store-app.cjs')
const { identityFor, manifest, packageVersion } = require('../scripts/build-store.cjs')

test('submission requires all three Partner Center values and refuses the preview identity', () => {
  assert.throws(() => identityFor(false, {}), /STORE_IDENTITY_NAME.*STORE_PUBLISHER.*STORE_PUBLISHER_DISPLAY_NAME/)
  const preview = identityFor(true, {})
  assert.throws(() => identityFor(false, {
    STORE_IDENTITY_NAME: preview.identity, STORE_PUBLISHER: preview.publisher,
    STORE_PUBLISHER_DISPLAY_NAME: preview.publisherDisplayName
  }), /Product identity/)
})

test('Store manifest escapes publisher data and lists only desktop full trust and mic', () => {
  const xml = manifest(identityFor(false, {
    STORE_IDENTITY_NAME: 'Example.Test', STORE_PUBLISHER: 'CN=Audio & Music',
    STORE_PUBLISHER_DISPLAY_NAME: 'Audio "A" & Music'
  }))
  assert.match(xml, /Publisher="CN=Audio &amp; Music"/)
  assert.match(xml, /Audio &quot;A&quot; &amp; Music/)
  assert.match(xml, /ProcessorArchitecture="x64"/)
  assert.match(xml, /Windows.FullTrustApplication/)
  assert.deepEqual(xml.match(/Capability Name="[^"]+"/g), [
    'Capability Name="runFullTrust"', 'Capability Name="microphone"'
  ])
  assert.doesNotMatch(xml, /{{|LocalPreview/)
})

test('Store version reserves the fourth component and rejects invalid version fields', () => {
  assert.equal(packageVersion('1.4.0'), '1.4.0.0')
  for (const v of ['0.1.0', '1.0.0.1', '1.1', '1.0.65536', '2.0.0-beta', '1.x.0']) {
    assert.throws(() => packageVersion(v))
  }
})

test('Store archive has the explicit distribution marker and only the ZIP runtime dependencies', async t => {
  const base = os.tmpdir()
  const temp = fs.mkdtempSync(path.join(base, 'ez-store-test-'))
  t.after(() => {
    if (path.dirname(temp) === base && path.basename(temp).startsWith('ez-store-test-')) {
      fs.rmSync(temp, { recursive: true })
    }
  })
  const archive = path.join(temp, 'app.asar')
  await archiveApp(temp, archive)
  const info = JSON.parse(asar.extractFile(archive, 'package.json'))
  assert.equal(info.distribution, 'store')
  assert.equal(info.version, pkg.storeVersion)
  assert.equal(info.dependencies, undefined)
  const names = asar.listPackage(archive).join('\n')
  assert.match(names, /main\.js/)
  assert.match(names, /discord-setup\.js/)
  assert.match(names, /board-ui\.js/)
  assert.match(names, /editor\.js/)
  assert.match(names, /settings\.js/)
  assert.doesNotMatch(names, /updat|\.exe|\.sys|\.yml/i)
  const modules = asar.listPackage(archive).map(entry => entry.split(path.sep))
    .filter(parts => parts[1] === 'node_modules' && parts.length === 3)
    .map(parts => parts[2]).sort()
  assert.deepEqual(modules, ['buffer-crc32', 'pend', 'yauzl', 'yazl'])
  for (const name of modules) assert.ok(asar.extractFile(archive, path.join('node_modules', name, 'LICENSE')).length)
  const html = asar.extractFile(archive, path.join('renderer', 'index.html')).toString()
  assert.doesNotMatch(html, /https?:|onclick=/)
  assert.match(html, /Content-Security-Policy/)
})
