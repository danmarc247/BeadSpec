// `bun run visual:windows`. See HELP in plan.mjs.
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { release } from 'node:os'
import { join, resolve } from 'node:path'
import { FOLDER, HELP, newestVersion, readOptions, timestamp } from './plan.mjs'

const repo = join(import.meta.dirname, '..', '..')
function run(file, args, options) {
  return new Promise((resolvePromise, reject) => {
    // Piped stdio avoids WSL hanging when a Windows binary inherits a Linux PTY.
    const child = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options })
    child.stdout.pipe(process.stdout)
    child.stderr.pipe(process.stderr)
    child.on('error', reject)
    child.on('close', (code, signal) => {
      if (code === 0) resolvePromise()
      else reject(new Error(`${file} exited with ${signal ? `signal ${signal}` : `code ${code}`}`))
    })
  })
}

/** Node.js for Windows, used from WSL only. Update both lines together, from nodejs.org/dist. */
const NODE_VERSION = 'v26.15.1'
const NODE_SHA256 = 'b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e'
const PACKAGES = ['playwright-core', 'playwright', '@playwright/test']

/** The demo as static files, so that Windows needs no development server. */
async function buildDemo() {
  const { build } = await import('vite')
  const outDir = join(repo, 'build', 'demo')
  await build({
    root: repo,
    configFile: join(repo, 'vite.demo.config.ts'),
    logLevel: 'warn',
    build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 5000, rolldownOptions: { input: join(repo, 'demo.html') } },
  })
}

function findEdge() {
  const { LOCALAPPDATA, ProgramFiles, 'ProgramFiles(x86)': programFiles86 } = process.env
  const installed = [ProgramFiles, programFiles86, LOCALAPPDATA].filter(Boolean)
    .map(base => join(base, 'Microsoft/Edge/Application/msedge.exe'))
  // Windows also keeps a copy of Edge for its own use.
  const core = join(LOCALAPPDATA, 'Microsoft/EdgeCore')
  const version = existsSync(core) && newestVersion(readdirSync(core))
  const found = [...installed, ...(version ? [join(core, version, 'msedge.exe')] : [])].find(existsSync)
  if (!found) throw new Error('Microsoft Edge was not found')
  return found
}

/** Test builds are not kept. Windows locks a program for a moment after it ends. */
const removeBuild = file => rmSync(file, { force: true, maxRetries: 20, retryDelay: 250 })

async function onWindows(options) {
  const root = join(process.env.LOCALAPPDATA, FOLDER)
  const out = resolve(options.out ?? join('build', 'visual-windows', timestamp(new Date())))
  if (options.demo) {
    if (!existsSync(join(repo, 'build/demo/demo.html'))) throw new Error('build/demo is missing')
    const temporary = join(root, 'temp')
    mkdirSync(temporary, { recursive: true })
    await run(process.execPath, [join(repo, 'node_modules/@playwright/test/cli.js'), 'test', '--config', 'playwright.windows.config.ts'], {
      cwd: repo,
      env: {
        ...process.env,
        TEMP: temporary, TMP: temporary, EDGE_PATH: findEdge(), DEMO_FILES: join(repo, 'build/demo'), DEMO_SCALES: options.scales.join(','),
        SCREENSHOT_DIR: out, SCREENSHOT_FORMAT: 'png', SCREENSHOT_WIDTH: '0',
      },
    })
    return
  }
  const { photographApp } = await import('./app.mjs')
  const app = join(root, 'app', 'beadspec.exe')
  if (resolve(options.exe) !== app) {
    mkdirSync(join(root, 'app'), { recursive: true })
    copyFileSync(options.exe, app)
  }
  let result
  try {
    result = await photographApp({ ...options, exe: app, out, root })
  } finally {
    removeBuild(app)
  }
  for (const problem of result.problems) console.log(`- ${problem}`)
  console.log(`${result.shots} images, ${result.problems.length} problems. See index.md beside the images.`)
  if (!result.complete) process.exitCode = 1
}

/** Windows cannot open its debugging ports to WSL, so everything runs on the Windows side. */
async function fromWsl(options) {
  const toWindows = path => execFileSync('wslpath', ['-w', path], { encoding: 'utf8' }).trim()
  const localAppData = execFileSync(
    '/mnt/c/Windows/System32/cmd.exe', ['/d', '/c', 'echo %LOCALAPPDATA%'], { cwd: '/mnt/c', encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim()
  const root = join(execFileSync('wslpath', ['-u', localAppData], { encoding: 'utf8' }).trim(), FOLDER)
  const runner = join(root, 'runner')
  const results = join(root, 'results', timestamp(new Date()))
  for (const folder of ['tools', 'app', 'results', 'runner']) mkdirSync(join(root, folder), { recursive: true })

  const node = join(root, 'tools', `node-${NODE_VERSION}.exe`)
  if (!existsSync(node)) {
    console.log(`Downloading Node.js ${NODE_VERSION} for Windows...`)
    const response = await fetch(`https://nodejs.org/dist/${NODE_VERSION}/win-x64/node.exe`)
    if (!response.ok) throw new Error(`nodejs.org answered ${response.status}`)
    const data = Buffer.from(await response.arrayBuffer())
    if (createHash('sha256').update(data).digest('hex') !== NODE_SHA256) throw new Error('node.exe has the wrong checksum')
    writeFileSync(node, data)
  }

  // Many small files, slow to copy: only when the version changed.
  const { version } = JSON.parse(readFileSync(join(repo, 'node_modules/playwright-core/package.json'), 'utf8'))
  const versionFile = join(runner, 'playwright-version')
  if (!existsSync(versionFile) || readFileSync(versionFile, 'utf8') !== version) {
    for (const name of PACKAGES) {
      cpSync(join(repo, 'node_modules', name), join(runner, 'node_modules', name), { recursive: true, dereference: true, force: true })
    }
    writeFileSync(versionFile, version)
  }
  writeFileSync(join(runner, 'package.json'), '{ "type": "module" }\n')
  const files = ['scripts/visual-windows', 'tests/ui', 'playwright.config.ts', 'playwright.screenshots.config.ts', 'playwright.windows.config.ts']
  if (options.demo) files.push('build/demo')
  for (const file of files) {
    rmSync(join(runner, file), { recursive: true, force: true })
    cpSync(join(repo, file), join(runner, file), { recursive: true })
  }

  const args = ['--out', toWindows(root) + `\\results\\${timestampOf(results)}`, '--scale', options.scales.join(',')]
  if (options.demo) args.push('--demo')
  else {
    const app = join(root, 'app', 'beadspec.exe')
    copyFileSync(resolve(options.exe), app)
    args.push('--exe', toWindows(app))
  }
  for (const name of ['project', 'home', 'tools']) if (options[name]) args.push(`--${name}`, options[name])
  if (options.frame) args.push('--frame')

  const out = resolve(options.out ?? join(repo, 'build', 'visual-windows', timestampOf(results)))
  try {
    await run(node, [toWindows(join(runner, 'scripts/visual-windows/cli.mjs')), ...args], { cwd: runner })
  } finally {
    if (existsSync(results)) cpSync(results, out, { recursive: true })
    rmSync(results, { recursive: true, force: true })
    removeBuild(join(root, 'app', 'beadspec.exe'))
  }
  console.log(`Images: ${out}`)
}
const timestampOf = folder => folder.split('/').at(-1)

try {
  const options = readOptions(process.argv.slice(2))
  if (options.help) console.log(HELP)
  else {
    const isStaged = !existsSync(join(repo, 'demo.html'))
    if (options.demo && !isStaged) await buildDemo()
    if (process.platform === 'win32') await onWindows(options)
    else if (/microsoft/i.test(release())) await fromWsl(options)
    else throw new Error('This test needs Windows, or WSL on Windows')
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
