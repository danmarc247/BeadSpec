// Draws every icon of the app, the web page and the docs from the SVG files in this folder.
// Run it after a change of those files: node scripts/icons/render.mjs (needs Inkscape).
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = join(here, '../..')
const work = mkdtempSync(join(tmpdir(), 'beadspec-icons-'))

/** The drawing for a size: on the pixel grid for 16, bolder up to 48, and with more air above that. */
const drawing = size => size <= 16 ? 'icon-tiny' : size <= 48 ? 'icon-small' : 'icon'

function png(name, size) {
  const file = join(work, `${name}-${size}.png`)
  execFileSync('inkscape', [join(here, `${name}.svg`), '-w', String(size), '-h', String(size), '-o', file], { stdio: 'ignore' })
  return readFileSync(file)
}

/** A Windows icon with one PNG for each size. */
function ico(sizes) {
  const images = sizes.map(size => png(drawing(size), size))
  const head = Buffer.alloc(6 + 16 * sizes.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(sizes.length, 4)
  let offset = head.length
  sizes.forEach((size, i) => {
    const at = 6 + 16 * i
    head.writeUInt8(size % 256, at) // 0 stands for 256
    head.writeUInt8(size % 256, at + 1)
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(images[i].length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += images[i].length
  })
  return Buffer.concat([head, ...images])
}

/** A macOS icon. Its large drawings leave the margin that macOS expects around an icon. */
function icns() {
  const types = [['icp4', 16], ['icp5', 32], ['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]]
  const parts = types.map(([type, size]) => {
    const image = png(size < 64 ? drawing(size) : 'icon-macos', size)
    const head = Buffer.alloc(8)
    head.write(type, 0, 'ascii')
    head.writeUInt32BE(image.length + 8, 4)
    return Buffer.concat([head, image])
  })
  const head = Buffer.alloc(8)
  head.write('icns', 0, 'ascii')
  head.writeUInt32BE(8 + parts.reduce((sum, part) => sum + part.length, 0), 4)
  return Buffer.concat([head, ...parts])
}

const save = (file, data) => writeFileSync(join(root, file), data)
const tauri = 'src-tauri/icons'

for (const [file, size] of [['32x32', 32], ['128x128', 128], ['128x128@2x', 256], ['icon', 512], ['StoreLogo', 50]]) save(`${tauri}/${file}.png`, png(drawing(size), size))
for (const size of [30, 44, 71, 89, 107, 142, 150, 284, 310]) save(`${tauri}/Square${size}x${size}Logo.png`, png(drawing(size), size))
save(`${tauri}/icon.ico`, ico([16, 20, 24, 32, 40, 48, 64, 128, 256]))
save(`${tauri}/icon.icns`, icns())
save(`${tauri}/tray-template.png`, png('tray-template', 44))

copyFileSync(join(here, 'icon-small.svg'), join(root, 'src/assets/logo.svg'))
for (const folder of ['public', 'docs-site/public']) {
  copyFileSync(join(here, 'icon-small.svg'), join(root, folder, 'favicon.svg'))
  save(`${folder}/favicon.ico`, ico([16, 32, 48]))
  save(`${folder}/apple-touch-icon.png`, png('icon', 180))
}
save('docs-site/public/logo.png', png('icon', 256))

rmSync(work, { recursive: true })
