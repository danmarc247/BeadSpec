// `bun run dev:test-data`: the desktop app in development mode, opened on a new test project.
//
// Tauri keeps settings, window state and web view data in folders named after the app
// identifier. A different identifier keeps them apart from the user's own, without any
// special code in the app.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createTestData, removeTestData, stopServer, type TestData } from './create.ts'
import { OPTIONS_HELP, readOptions } from './options.ts'
import { runCli } from './tools.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const IDENTIFIER = 'com.beadsspec.app.testdata'

/** Folders where Tauri may keep the data of the test app. */
function appDataFolders({ home }: TestData): string[] {
  if (process.platform === 'darwin') return [join(home, 'Library', 'Application Support', IDENTIFIER)]
  if (process.platform !== 'win32') return [join(home, '.local', 'share', IDENTIFIER)]
  // Windows can ignore the changed environment and use the real profile.
  const { APPDATA, LOCALAPPDATA } = process.env
  return [join(home, 'AppData', 'Roaming'), join(home, 'AppData', 'Local'), APPDATA, LOCALAPPDATA]
    .flatMap(base => (base ? [join(base, IDENTIFIER)] : []))
}

function clearAppData(testData: TestData) {
  for (const folder of appDataFolders(testData)) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

function startApp({ project, env }: TestData): Promise<number | null> {
  const { app } = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'))
  const [main, ...others] = app.windows
  // Merging replaces lists as a whole, so this one needs every window.
  const config = { identifier: IDENTIFIER, app: { windows: [{ ...main, title: 'BeadSpec (test data)' }, ...others] } }

  const home = homedir()
  const xauthority = join(home, '.Xauthority')
  const child = spawn(
    process.execPath,
    [join(ROOT, 'node_modules', '@tauri-apps', 'cli', 'tauri.js'), 'dev', '--config', JSON.stringify(config)],
    {
      cwd: ROOT,
      stdio: 'inherit',
      env: {
        // Rust and X11 find these files through the home folder, which changes.
        CARGO_HOME: join(home, '.cargo'),
        RUSTUP_HOME: join(home, '.rustup'),
        ...(existsSync(xauthority) && { XAUTHORITY: xauthority }),
        ...env,
        VITE_TEST_DATA: '1',
      },
    },
  )
  console.log(`\nStarting BeadSpec with the test project ${project}\n`)
  // Stay until the app has closed, then clean up. Ctrl+C reaches the app by itself.
  process.on('SIGINT', () => {})
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) process.on(signal, () => child.kill('SIGINT'))
  return new Promise((done, fail) => {
    child.on('error', fail)
    child.on('exit', done)
  })
}

await runCli(async () => {
  const options = readOptions()
  if (!options) {
    return console.log(`Usage: bun run dev:test-data [folder] [options]

Creates a test project and starts the desktop app on it in development mode.
Your own settings and projects stay as they are. Without a folder, the test
project is deleted when the app closes.
${OPTIONS_HELP}`)
  }

  const testData = createTestData(options)
  try {
    clearAppData(testData)
    for (const folder of appDataFolders(testData)) {
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, 'app.json'), JSON.stringify({ 'last-active-project': testData.project }))
    }
    process.exitCode = (await startApp(testData)) ?? 0
  } finally {
    clearAppData(testData)
    if (options.folder) stopServer(testData.folder)
    else removeTestData(testData.folder)
  }
})
