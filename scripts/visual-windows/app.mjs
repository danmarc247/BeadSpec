// Runs on Windows: starts the test build, photographs it over its debugging port, ends it.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { basename, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { appDataFiles, appDataFolders, appEnvironment, renderIndex, shotName, shotsFor } from './plan.mjs'
import { SIZES, THEMES, VIEWS, unlistedViews } from './views.mjs'

const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
const START_TIMEOUT = 40_000

const powershell = args => execFileSync(
  POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args],
  { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
).trim()

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer().once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

/** Delete a folder that only the test build uses. A link is refused, not followed. */
function removeFolder(folder) {
  const stat = lstatSync(folder, { throwIfNoEntry: false })
  if (!stat) return
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`${folder} is not a plain folder; remove it yourself`)
  // WebView2 lets go of its files a moment after its processes have ended.
  rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
}

const killTree = pid => {
  try {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  } catch { /* it has already ended */ }
}

/** End the app of a run that was interrupted. The id may belong to another program by now. */
function endLeftover(pidFile, exe) {
  if (!existsSync(pidFile)) return
  const pid = Number(readFileSync(pidFile, 'utf8'))
  if (Number.isInteger(pid) && pid > 0) {
    const path = powershell(['-Command', `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).Path`])
    if (path.toLowerCase() === exe.toLowerCase()) killTree(pid)
  }
  rmSync(pidFile, { force: true })
}

async function connect(port, child) {
  const deadline = Date.now() + START_TIMEOUT
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`The app ended while starting, with code ${child.exitCode}`)
    const ready = await fetch(`http://127.0.0.1:${port}/json/version`).then(r => r.ok, () => false)
    if (ready) return chromium.connectOverCDP(`http://127.0.0.1:${port}`)
    await sleep(200)
  }
  throw new Error('The app opened no debugging port')
}

async function findPages(browser) {
  const deadline = Date.now() + START_TIMEOUT
  while (Date.now() < deadline) {
    const pages = browser.contexts().flatMap(context => context.pages())
    const quickCapture = pages.find(page => page.url().includes('quick-capture'))
    const main = pages.find(page => page !== quickCapture && /^(https?|tauri):\/\/tauri\.localhost/.test(page.url()))
    if (main && quickCapture) return { main, 'quick-capture': quickCapture }
    await sleep(200)
  }
  throw new Error('The windows of the app did not appear')
}

/** Wait for data. Returns a note when the page still shows a spinner. */
async function settle(page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const busy = page.locator('.animate-spin, .animate-pulse, [aria-busy="true"]')
  const deadline = Date.now() + 8000
  while (await busy.count()) {
    if (Date.now() > deadline) return 'still loading after 8 seconds'
    await sleep(100)
  }
  await sleep(200)
}

const resize = (session, { size, scale }) =>
  session.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: scale, mobile: false })

export async function photographApp({ exe, out, root, scales, project, home, tools, frame }) {
  const pidFile = join(root, 'app.pid')
  const profiles = join(root, 'profiles')
  const dataFolders = appDataFolders(process.env)
  const shots = []
  const problems = []
  let browserVersion
  let displayScale
  mkdirSync(out, { recursive: true })
  endLeftover(pidFile, exe)
  removeFolder(profiles)

  /** Start the app and connect to it. The caller ends it, also when this fails. */
  async function start(theme, run) {
    // Its own profile for each start: WebView2 lets go of the previous one a little late.
    const profile = join(profiles, `${theme}-${run.attempt}`)
    for (const folder of dataFolders) removeFolder(folder)
    mkdirSync(dataFolders[0], { recursive: true })
    for (const [name, content] of Object.entries(appDataFiles({ theme, project }))) {
      writeFileSync(join(dataFolders[0], name), JSON.stringify(content))
    }
    const port = await freePort()
    run.child = spawn(exe, [], { cwd: root, env: appEnvironment(process.env, { port, profile, home, tools }), stdio: 'ignore' })
    // Without a listener, an executable that cannot start would end this script.
    run.child.on('error', error => problems.push(`The app did not start: ${error.message}`))
    if (run.child.pid) writeFileSync(pidFile, String(run.child.pid))
    run.browser = await connect(port, run.child)
    browserVersion = run.browser.version()
    run.pages = await findPages(run.browser)
    for (const [name, page] of Object.entries(run.pages)) {
      page.setDefaultTimeout(8000)
      page.on('pageerror', error => run.errors.push(`uncaught: ${error.message}`))
      page.on('console', message => { if (message.type() === 'error') run.errors.push(message.text()) })
      run.sessions[name] = await page.context().newCDPSession(page)
      await run.sessions[name].send('Emulation.setFocusEmulationEnabled', { enabled: true })
      // Errors from before the connection are lost, so start the page once more.
      await page.reload()
    }
    displayScale = await run.pages.main.evaluate(() => devicePixelRatio)
    run.nav = run.pages.main.getByRole('navigation', { name: 'Main views' })
    await run.nav.waitFor({ state: 'attached', timeout: START_TIMEOUT })
    const note = await settle(run.pages.main)
    if (note) problems.push(`Start, ${theme}: ${note}`)
  }

  async function stop({ browser, child }) {
    await browser?.close().catch(() => {})
    if (child?.pid) killTree(child.pid)
    rmSync(pidFile, { force: true })
  }

  async function photographTheme(theme, run) {
    const skipped = new Set()
    for (const shot of shotsFor(theme, { views: VIEWS, sizes: SIZES, scales })) {
      const { view } = shot
      const page = run.pages[view.window ?? 'main']
      const session = run.sessions[view.window ?? 'main']
      const name = shotName({ ...shot, view: view.id })
      try {
        await resize(session, shot)
        if (await view.open(page) === false) {
          skipped.add(view.id)
          continue
        }
        const note = await settle(page)
        const { data } = await session.send('Page.captureScreenshot', { format: 'png' })
        writeFileSync(join(out, name), Buffer.from(data, 'base64'))
        shots.push({ name, view: view.id, theme, notes: note ? [note] : [], errors: run.errors.splice(0) })
        await view.close?.(page)
      } catch (error) {
        problems.push(`${name}: ${error.message.split('\n')[0]}`)
      }
    }
    for (const id of skipped) problems.push(`"${id}" is not offered by the app in this state (${theme})`)
    for (const name of unlistedViews(await run.nav.getByRole('button').allTextContents())) {
      problems.push(`"${name}" is in the navigation but has no entry in views.mjs`)
    }
    if (frame) {
      const name = `window-frame-${theme}.png`
      await run.sessions.main.send('Emulation.clearDeviceMetricsOverride')
      powershell(['-File', join(import.meta.dirname, 'frame.ps1'), '-AppProcessId', String(run.child.pid), '-Out', join(out, name)])
      shots.push({ name, view: 'window-frame', theme, notes: [], errors: run.errors.splice(0) })
    }
  }

  let finished = 0
  for (const theme of THEMES) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const run = { attempt, sessions: {}, errors: [] }
      let started = false
      try {
        await start(theme, run)
        started = true
        await photographTheme(theme, run)
        finished++
      } catch (error) {
        problems.push(`${started ? 'Stopped' : 'Failed to start'}, ${theme}, attempt ${attempt}: ${error.message.split('\n')[0]}`)
      } finally {
        await stop(run)
      }
      if (started) break
    }
  }
  for (const folder of [profiles, ...dataFolders]) removeFolder(folder)

  writeFileSync(join(out, 'index.md'), renderIndex({
    title: 'BeadSpec+ on Windows',
    facts: {
      App: `${basename(exe)}, SHA-256 ${createHash('sha256').update(readFileSync(exe)).digest('hex')}`,
      WebView2: browserVersion,
      Windows: powershell(['-Command', '[Environment]::OSVersion.Version.ToString()']),
      Project: project ?? 'none',
      Scaling: scales.map(scale => `${Math.round(scale * 100)} %`).join(', ') + ' (set through the debugging port)',
      ...(displayScale && { 'Display of this machine': `${Math.round(displayScale * 100)} %` }),
    },
    shots,
    problems: [...new Set(problems)],
  }))
  return { shots: shots.length, problems: [...new Set(problems)], complete: finished === THEMES.length }
}
