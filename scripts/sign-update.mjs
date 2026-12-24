// Signs the finished files of a release, so that installed copies can check an update.
//   node scripts/sign-update.mjs <folder with the files> <tag of the release>
// Writes a .sig file next to each file that BeadSpec+ installs, and latest.json.
//
// It needs no packages, because the job that runs it holds the signing key. The key is in the
// format of `tauri signer generate` (minisign), and the signatures have the
// form of `tauri signer sign`. The key and its password are never printed.
import { createHash, createPrivateKey, createPublicKey, scryptSync, sign, verify } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const UPDATE_FILE = 'latest.json'

/** The files that BeadSpec+ can install, by the names that src-tauri/src/tools/release.rs looks for. */
export const TARGETS = [
  { target: 'windows-x86_64-nsis', end: '_x64-setup.exe' },
  { target: 'darwin-aarch64-app', end: '_aarch64.app.tar.gz' },
  { target: 'linux-x86_64-appimage', end: '_amd64.AppImage' },
]

const SECRET_KEY_BYTES = 158
const KEY_ID = 8

/** The data line of a minisign text that was encoded as base64 once more, as Tauri does. */
const dataOf = text => Buffer.from(Buffer.from(text.trim(), 'base64').toString('utf8').split(/\r?\n/)[1] ?? '', 'base64')

export function readPublicKey(text) {
  const data = dataOf(text)
  if (data.length !== 42 || data.toString('latin1', 0, 2) !== 'Ed') throw new Error('The public key in tauri.conf.json cannot be read')
  const x = data.subarray(2 + KEY_ID).toString('base64url')
  return { id: data.subarray(2, 2 + KEY_ID), key: createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' }) }
}

/** The same choice of values as libsodium, for the limits that are stored in the key. */
function scryptOptions(operations, memory) {
  const r = 8
  const work = Math.max(32768, operations)
  const cost = most => 2 ** Math.max(1, Math.floor(Math.log2(most)))
  if (work < memory / 32) return { r, p: 1, N: cost(work / (r * 4)) }
  const N = cost(memory / (r * 128))
  return { r, N, p: Math.max(1, Math.floor(Math.min(0x3fffffff, work / 4 / N) / r)) }
}

export function readSecretKey(text, password) {
  const data = dataOf(text)
  if (data.length !== SECRET_KEY_BYTES) throw new Error('The signing key cannot be read')
  const secret = Buffer.from(data.subarray(54))
  const kdf = data.toString('latin1', 2, 4)
  if (kdf === 'Sc') {
    const { N, r, p } = scryptOptions(Number(data.readBigUInt64LE(38)), Number(data.readBigUInt64LE(46)))
    const stream = scryptSync(password, data.subarray(6, 38), secret.length, { N, r, p, maxmem: 256 * N * r })
    stream.forEach((byte, index) => { secret[index] ^= byte })
  } else if (kdf !== '\0\0') {
    throw new Error('The signing key cannot be read')
  }
  const seed = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), secret.subarray(KEY_ID, KEY_ID + 32)])
  return { id: secret.subarray(0, KEY_ID), key: createPrivateKey({ key: seed, format: 'der', type: 'pkcs8' }) }
}

const digest = bytes => createHash('blake2b512').update(bytes).digest()

/** The text of a .sig file. The version in it is part of what is signed. */
export function signFile(secret, bytes, { name, version, time }) {
  const signature = sign(null, digest(bytes), secret.key)
  const comment = `timestamp:${time}\tfile:${name}\tversion:${version}`
  const whole = sign(null, Buffer.concat([signature, Buffer.from(comment)]), secret.key)
  const line = Buffer.concat([Buffer.from('ED'), secret.id, signature]).toString('base64')
  const text = `untrusted comment: signature from tauri secret key\n${line}\ntrusted comment: ${comment}\n${whole.toString('base64')}\n`
  return Buffer.from(text).toString('base64')
}

/** Checks a signature the way the app does. Throws when the app would refuse the file. */
export function checkFile(publicKey, bytes, text, version) {
  const [, line = '', comment = '', whole = ''] = Buffer.from(text, 'base64').toString('utf8').split('\n')
  const data = Buffer.from(line, 'base64')
  const signature = data.subarray(2 + KEY_ID)
  const trusted = comment.replace(/^trusted comment: /, '')
  const fits = data.toString('latin1', 0, 2) === 'ED'
    && data.subarray(2, 2 + KEY_ID).equals(publicKey.id)
    && verify(null, digest(bytes), publicKey.key, signature)
    && verify(null, Buffer.concat([signature, Buffer.from(trusted)]), publicKey.key, Buffer.from(whole, 'base64'))
  if (!fits) throw new Error('A signature does not fit the public key in tauri.conf.json')
  if (!trusted.split('\t').includes(`version:${version}`)) throw new Error('A signature is for another version')
}

/** Signs each file in `folder` that the app can install, and lists them. */
export function signRelease({ folder, tag, version, repository, secret, publicKey, now = new Date() }) {
  const files = readdirSync(folder)
  const platforms = {}
  for (const { target, end } of TARGETS) {
    const found = files.filter(file => file.endsWith(end))
    if (found.length !== 1) throw new Error(`Expected one file that ends with ${end}, but found ${found.length}`)
    const [name] = found
    if (!name.includes(version)) throw new Error(`${name} is not a file of version ${version}`)
    const bytes = readFileSync(join(folder, name))
    const signature = signFile(secret, bytes, { name, version, time: Math.floor(now.getTime() / 1000) })
    checkFile(publicKey, bytes, signature, version)
    writeFileSync(join(folder, `${name}.sig`), signature)
    platforms[target] = { url: `https://github.com/${repository}/releases/download/${tag}/${encodeURIComponent(name)}`, signature }
  }
  const list = { version, pub_date: now.toISOString(), platforms }
  writeFileSync(join(folder, UPDATE_FILE), `${JSON.stringify(list, null, 2)}\n`)
  return list
}

function main([folder, tag]) {
  if (!folder || !tag) throw new Error(`Usage: node scripts/${basename(import.meta.url)} <folder> <tag>`)
  const root = join(fileURLToPath(import.meta.url), '..', '..')
  const config = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'))
  const { TAURI_SIGNING_PRIVATE_KEY: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password = '', GITHUB_REPOSITORY: repository } = process.env
  if (!key || !repository) throw new Error('TAURI_SIGNING_PRIVATE_KEY and GITHUB_REPOSITORY have to be set')
  const list = signRelease({
    folder, tag, version: config.version, repository,
    secret: readSecretKey(key, password), publicKey: readPublicKey(config.plugins.updater.pubkey),
  })
  console.log(`Signed for version ${list.version}: ${Object.keys(list.platforms).join(', ')}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
