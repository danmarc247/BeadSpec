// Prints the text of a GitHub release: the changelog section of the tagged version.
//   node scripts/release-notes.mjs v0.3.0
// Fails when the tag, the app version and the changelog do not agree.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { VERSION_FILES, findProblems, readVersion } from './version.mjs'

export function releaseNotes({ changelog, version, tag, repository }) {
  if (tag !== `v${version}`) throw new Error(`The tag is ${tag}, but the app has version ${version}. Expected v${version}`)

  const lines = changelog.split(/\r?\n/)
  const start = lines.findIndex(line => line.startsWith(`## [${version}]`))
  const rest = start === -1 ? [] : lines.slice(start + 1)
  const end = rest.findIndex(line => /^## |^\[[^\]]+\]: /.test(line))
  const section = rest.slice(0, end === -1 ? undefined : end).join('\n').trim()
  if (!section) throw new Error(`CHANGELOG.md has no changes for ${version}`)

  const files = `https://github.com/${repository}/blob/${tag}/`
  const changes = section.replace(/\]\((?![a-z][a-z\d+.-]*:|#)([^)\s]+)/gi, (_, path) => `](${files}${path}`)
  return `${changes}

## Install

Read the [installation guide](${files}docs-site/guide/installation.md) first. It lists what you need and what to do when your system warns about the installer. The files are not signed by Apple or Microsoft.

- **macOS (Apple Silicon only):** \`.dmg\`
- **Windows:** \`.exe\` or \`.msi\`
- **Linux:** \`.AppImage\`, \`.deb\` or \`.rpm\`

To update, open **Settings → Tools & Updates**, or install the new version over the old one.
`
}

function main(tag) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const read = path => readFileSync(join(root, path), 'utf8')
  const versions = Object.fromEntries(VERSION_FILES.map(file => [file.path, readVersion(read(file.path), file)]))
  const changelog = read('CHANGELOG.md')
  const problems = findProblems(versions, changelog)
  if (problems.length > 0) throw new Error(problems.join('\n'))
  const repository = process.env.GITHUB_REPOSITORY ?? 'danmarc247/BeadSpecPlus'
  process.stdout.write(releaseNotes({ changelog, version: versions['package.json'], tag, repository }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv[2])
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
