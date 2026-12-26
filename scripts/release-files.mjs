// Collects the finished files of one system for a release.
//   node scripts/release-files.mjs <bundle folder> <macos|windows|linux> <new folder>
// Fails when one is missing, so that an incomplete release is noticed at once.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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

/** The program for the browser with its web files, as `headless.sh` expects them. */
export function packHeadless(program, dist, version, target) {
  const folder = `beadspec-server_${version}_linux_x86_64`
  const work = mkdtempSync(join(tmpdir(), 'beadspec-headless-'))
  try {
    mkdirSync(join(work, folder))
    copyFileSync(program, join(work, folder, 'beadspec-server'))
    copyFileSync(new URL('./headless.sh', import.meta.url), join(work, folder, 'headless.sh'))
    cpSync(dist, join(work, folder, 'dist'), { recursive: true })
    const archive = join(target, `${folder}.tar.gz`)
    execFileSync('tar', ['-czf', archive, '--owner=0', '--group=0', '-C', work, folder], { stdio: 'inherit' })
    writeFileSync(`${archive}.sha256`, `${createHash('sha256').update(readFileSync(archive)).digest('hex')}  ${folder}.tar.gz\n`)
    return archive
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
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
  if (system === 'linux') packHeadless(join(bundles, '..', 'beadspec-server'), join(root, 'dist'), version, target)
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
