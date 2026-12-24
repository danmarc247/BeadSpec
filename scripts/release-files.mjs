// Collects the finished files of one system for a release.
//   node scripts/release-files.mjs <bundle folder> <macos|windows|linux> <new folder>
// Fails when one is missing, so that an incomplete release is noticed at once.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Folder and end of the name of each file. */
const FILES = {
  macos: [['dmg', '_aarch64.dmg']],
  windows: [['msi', '_x64_en-US.msi'], ['nsis', '_x64-setup.exe']],
  linux: [['appimage', '_amd64.AppImage'], ['deb', '_amd64.deb'], ['rpm', '.x86_64.rpm']],
}

export function findFiles(bundles, system, version) {
  if (!Object.hasOwn(FILES, system)) throw new Error(`Unknown system: ${system}`)
  return FILES[system].map(([folder, end]) => {
    const found = readdirSync(join(bundles, folder)).filter(name => name.endsWith(end) && name.includes(version))
    if (found.length !== 1) throw new Error(`Expected one file ${folder}/*${end} of version ${version}, but found ${found.length}`)
    return join(folder, found[0])
  })
}

function main([bundles, system, target]) {
  const root = join(fileURLToPath(import.meta.url), '..', '..')
  const { version, productName } = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'))
  const files = findFiles(bundles, system, version)
  mkdirSync(target, { recursive: true })
  for (const file of files) copyFileSync(join(bundles, file), join(target, file.replace(/^.*[\\/]/, '')))
  if (system === 'macos') {
    // An update replaces the app itself, not the disk image. Without the variable, the archive
    // gets extra ._ files, which break the signature of the app.
    execFileSync('tar', ['-czf', join(target, `${productName}_${version}_aarch64.app.tar.gz`), '-C', join(bundles, 'macos'), `${productName}.app`], {
      env: { ...process.env, COPYFILE_DISABLE: '1' }, stdio: 'inherit',
    })
  }
  console.log(readdirSync(target).join('\n'))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
