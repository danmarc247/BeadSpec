import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const root = fileURLToPath(new URL('../..', import.meta.url))
const read = file => readFileSync(join(root, file))
const sizeOf = png => {
  expect(png.toString('latin1', 1, 4)).toBe('PNG')
  return [png.readUInt32BE(16), png.readUInt32BE(20)]
}

it('has a Windows icon with a picture for every size', () => {
  const ico = read('src-tauri/icons/icon.ico')
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
    const offset = ico.readUInt32LE(6 + 16 * i + 12)
    const [width] = sizeOf(ico.subarray(offset, offset + ico.readUInt32LE(6 + 16 * i + 8)))
    expect(ico.readUInt8(6 + 16 * i)).toBe(width % 256)
    return width
  })
  expect(sizes).toEqual([16, 20, 24, 32, 40, 48, 64, 128, 256])
})

it('has a macOS icon from 16 to 1024 pixels', () => {
  const icns = read('src-tauri/icons/icon.icns')
  expect(icns.readUInt32BE(4)).toBe(icns.length)
  const sizes = new Set()
  for (let at = 8; at < icns.length; at += icns.readUInt32BE(at + 4)) sizes.add(sizeOf(icns.subarray(at + 8))[0])
  expect([...sizes]).toEqual([16, 32, 64, 128, 256, 512, 1024])
})

it('has pictures of the size in their name', () => {
  for (const [file, size] of [['32x32', 32], ['128x128', 128], ['128x128@2x', 256], ['Square310x310Logo', 310], ['tray-template', 44]]) {
    expect(sizeOf(read(`src-tauri/icons/${file}.png`)), file).toEqual([size, size])
  }
})

it('shows the same drawing in the app, on its web pages and in the docs', () => {
  const logo = read('scripts/icons/icon-small.svg').toString()
  for (const file of ['src/assets/logo.svg', 'public/favicon.svg', 'docs-site/public/favicon.svg']) expect(read(file).toString(), file).toBe(logo)
  for (const page of ['index.html', 'quick-capture.html', 'demo.html']) {
    for (const [, href] of read(page).toString().matchAll(/rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)) expect(existsSync(join(root, 'public', href)), `${page} ${href}`).toBe(true)
    expect(read(page).toString()).toContain('/favicon.svg')
  }
})
