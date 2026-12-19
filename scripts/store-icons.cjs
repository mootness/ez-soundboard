const fs = require('node:fs')
const path = require('node:path')
const { PNG } = require('pngjs')

// Derive each asset from the same square source as the tray and installer.
// Average premultiplied colors to keep edges smooth against either Windows theme.
function resize(src, width, height) {
  const dest = new PNG({ width, height })
  const offset = (width - height) / 2
  const scale = src.width / height
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < height; x++) {
      let red = 0, green = 0, blue = 0, alpha = 0, count = 0
      for (let sy = Math.round(y * scale); sy < Math.round((y + 1) * scale); sy++) {
        for (let sx = Math.round(x * scale); sx < Math.round((x + 1) * scale); sx++) {
          const i = 4 * (sy * src.width + sx)
          const a = src.data[i + 3]
          red += src.data[i] * a
          green += src.data[i + 1] * a
          blue += src.data[i + 2] * a
          alpha += a
          count++
        }
      }
      if (!alpha) continue
      const out = 4 * (y * width + offset + x)
      dest.data.set([Math.round(red / alpha), Math.round(green / alpha),
        Math.round(blue / alpha), Math.round(alpha / count)], out)
    }
  }
  return PNG.sync.write(dest)
}

function writeIcons(directory) {
  fs.mkdirSync(directory, { recursive: true })
  const src = PNG.sync.read(fs.readFileSync(path.join(__dirname, '../assets/icon.png')))
  if (src.width !== src.height || src.width < 256) throw new Error('Expected a square icon at least 256px wide')
  for (const [name, width, height] of [
    ['StoreLogo', 50, 50], ['Square44x44Logo', 44, 44],
    ['Square150x150Logo', 150, 150], ['Wide310x150Logo', 310, 150]
  ]) {
    fs.writeFileSync(path.join(directory, name + '.png'), resize(src, width, height))
  }
  // Single 256px PNG in an ICO container for the executable resource.
  const png = resize(src, 256, 256)
  const header = Buffer.alloc(22)
  header.writeUInt16LE(1, 2) // ICO
  header.writeUInt16LE(1, 4) // number of images
  header.writeUInt16LE(1, 10) // planes
  header.writeUInt16LE(32, 12)
  header.writeUInt32LE(png.length, 14)
  header.writeUInt32LE(header.length, 18)
  return Buffer.concat([header, png])
}

module.exports = { writeIcons }
