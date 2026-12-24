import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkFile, readPublicKey, readSecretKey, signFile, signRelease } from './sign-update.mjs'

const root = join(import.meta.dirname, '..')
const tauri = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js')
const config = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'))
const PASSWORD = 'only for this test'
const read = (...path) => readFileSync(join(...path), 'utf8')
const lines = signature => Buffer.from(signature, 'base64').toString('utf8').split('\n')

let folder
/** Without the keys of the person who runs the tests. */
const run = (...args) => execFileSync(process.execPath, [tauri, 'signer', ...args], {
  env: Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('TAURI_'))), stdio: 'pipe',
})

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'beadspec-sign-'))
  run('generate', '--ci', '-p', PASSWORD, '-w', join(folder, 'a.key'))
  run('generate', '--ci', '-p', PASSWORD, '-w', join(folder, 'b.key'))
}, 60_000)
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const secretOf = name => readSecretKey(read(folder, `${name}.key`), PASSWORD)
const publicOf = name => readPublicKey(read(folder, `${name}.key.pub`))

describe('signatures of updates', () => {
  it('have the form of the ones that the Tauri command makes', () => {
    const file = join(folder, 'BeadSpec.bin')
    writeFileSync(file, 'the finished file')
    run('sign', '-f', join(folder, 'a.key'), '-p', PASSWORD, '--app-version', '1.2.3', file)
    const theirs = lines(read(`${file}.sig`))
    const time = /timestamp:(\d+)/.exec(theirs[2])[1]
    const ours = signFile(secretOf('a'), readFileSync(file), { name: 'BeadSpec.bin', version: '1.2.3', time })
    // The signatures themselves differ, because Tauri adds random bytes to each.
    const form = ([untrusted, line, trusted, whole]) => [untrusted, Buffer.from(line, 'base64').toString('hex', 0, 10), trusted, whole.length]
    expect(form(lines(ours))).toEqual(form(theirs))
    for (const signature of [ours, read(`${file}.sig`)]) {
      expect(() => checkFile(publicOf('a'), readFileSync(file), signature, '1.2.3')).not.toThrow()
    }
  }, 60_000)

  it('are refused for another file, key or version', () => {
    const file = Buffer.from('the finished file')
    const signature = signFile(secretOf('a'), file, { name: 'x', version: '1.2.3', time: 1 })
    expect(() => checkFile(publicOf('a'), Buffer.from('another file'), signature, '1.2.3')).toThrow('does not fit')
    expect(() => checkFile(publicOf('b'), file, signature, '1.2.3')).toThrow('does not fit')
    expect(() => checkFile(publicOf('a'), file, signature, '1.2.4')).toThrow('another version')
    const changed = Buffer.from(Buffer.from(signature, 'base64').toString('utf8').replace('1.2.3', '1.2.4')).toString('base64')
    expect(() => checkFile(publicOf('a'), file, changed, '1.2.4')).toThrow('does not fit')
  })
})

describe('a signed release', () => {
  const FILES = ['BeadSpec_1.2.3_x64-setup.exe', 'BeadSpec_1.2.3_aarch64.app.tar.gz', 'BeadSpec_1.2.3_amd64.AppImage', 'BeadSpec_1.2.3_amd64.deb']
  const release = (files, options) => {
    const place = mkdtempSync(join(folder, 'release-'))
    for (const file of files) writeFileSync(join(place, file), file)
    const list = () => signRelease({
      folder: place, tag: 'v1.2.3', version: '1.2.3', repository: 'owner/app', secret: secretOf('a'), publicKey: publicOf('a'), ...options,
    })
    return { place, list }
  }

  it('lists what the app can install, under the names the app looks for', () => {
    const { place, list } = release(FILES)
    list()
    const { version, platforms } = JSON.parse(read(place, 'latest.json'))
    expect(version).toBe('1.2.3')
    expect(Object.keys(platforms)).toEqual(['windows-x86_64-nsis', 'darwin-aarch64-app', 'linux-x86_64-appimage'])
    expect(platforms['linux-x86_64-appimage']).toEqual({
      url: 'https://github.com/owner/app/releases/download/v1.2.3/BeadSpec_1.2.3_amd64.AppImage',
      signature: read(place, 'BeadSpec_1.2.3_amd64.AppImage.sig'),
    })
    expect(existsSync(join(place, 'BeadSpec_1.2.3_amd64.deb.sig'))).toBe(false)
  })

  it('is refused when a file is missing, has another version, or the key is not the one of the app', () => {
    expect(release(FILES.slice(1)).list).toThrow('_x64-setup.exe')
    expect(release(FILES, { version: '1.2.4' }).list).toThrow('not a file of version 1.2.4')
    const { place, list } = release(FILES, { publicKey: publicOf('b') })
    expect(list).toThrow('does not fit')
    expect(existsSync(join(place, 'latest.json'))).toBe(false)
  })

  it('can be checked with the public key in the app', () => {
    expect(() => readPublicKey(config.plugins.updater.pubkey)).not.toThrow()
  })
})
