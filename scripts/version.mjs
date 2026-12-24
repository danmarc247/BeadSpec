// Keeps the app version identical in every file that declares it.
//   node scripts/version.mjs check
//   node scripts/version.mjs set 0.3.0
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SEMVER = String.raw`\d+\.\d+\.\d+`

/** Each pattern captures the text before the version, then the version itself. */
export const VERSION_FILES = [
  { path: 'package.json', pattern: new RegExp(`^(\\s*"version":\\s*")(${SEMVER})`, 'm') },
  { path: 'src-tauri/tauri.conf.json', pattern: new RegExp(`^(\\s*"version":\\s*")(${SEMVER})`, 'm') },
  { path: 'src-tauri/Cargo.toml', pattern: new RegExp(`(\\[package\\][^[]*?\\nversion\\s*=\\s*")(${SEMVER})`) },
  { path: 'src-tauri/Cargo.lock', pattern: new RegExp(`(name = "beadspec"\\r?\\nversion = ")(${SEMVER})`) },
]

export function readVersion(text, { path, pattern }) {
  const match = text.match(pattern)
  if (!match) throw new Error(`No version found in ${path}`)
  return match[2]
}

export function replaceVersion(text, file, next) {
  readVersion(text, file)
  return text.replace(file.pattern, (_, before) => before + next)
}

export function compareVersions(a, b) {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  const index = left.findIndex((part, i) => part !== right[i])
  return index === -1 ? 0 : Math.sign(left[index] - right[index])
}

/** Returns a list of problems; an empty list means the versions are consistent. */
export function findProblems(versions, changelog) {
  const problems = []
  const [first, ...rest] = Object.entries(versions)
  for (const [path, version] of rest) {
    if (version !== first[1]) problems.push(`${path} has ${version}, but ${first[0]} has ${first[1]}`)
  }
  if (!changelog.includes(`## [${first[1]}]`)) problems.push(`CHANGELOG.md has no entry for ${first[1]}`)
  return problems
}

export function assertNextVersion(current, next) {
  if (!new RegExp(`^${SEMVER}$`).test(next ?? '')) throw new Error('Give a version such as 0.3.0')
  if (!next.startsWith('0.')) throw new Error('BeadSpec+ stays below 1.0')
  if (compareVersions(next, current) <= 0) throw new Error(`${next} is not newer than ${current}`)
}

function main([command, next]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const read = path => readFileSync(join(root, path), 'utf8')
  const versions = () => Object.fromEntries(VERSION_FILES.map(file => [file.path, readVersion(read(file.path), file)]))

  if (command === 'set') {
    assertNextVersion(versions()['package.json'], next)
    const updated = VERSION_FILES.map(file => [file.path, replaceVersion(read(file.path), file, next)])
    for (const [path, text] of updated) writeFileSync(join(root, path), text)
    console.log(`Version set to ${next}. Add a CHANGELOG.md entry, then run: node scripts/version.mjs check`)
  } else if (command === 'check') {
    const problems = findProblems(versions(), read('CHANGELOG.md'))
    if (problems.length > 0) throw new Error(problems.join('\n'))
    console.log(`Version ${versions()['package.json']} is consistent`)
  } else {
    throw new Error('Usage: node scripts/version.mjs check | set <version>')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
