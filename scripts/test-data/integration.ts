// `bun run test:integration`: creates real projects and runs src-tauri/tests/integration.rs
// and the ignored tests of src-tauri/tests/mcp on them. Then runs the tests that create their own
// projects. rust-tests.ts lists them all.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createTestData, leftoverProcesses, removeTestData, type Backend, type TestData } from './create.ts'
import { BD_TESTS, DESKTOP_TESTS, PARTS, PROJECT_TESTS } from './rust-tests.ts'
import { UserError, findProgram, requireProgram, runCli } from './tools.ts'

const RUST_DIR = resolve(import.meta.dirname, '../../src-tauri')
/**
 * How to start a test that opens windows, or null if it cannot run here. On Linux it gets a display and
 * a session bus of its own. Windows has neither, and the app would use the settings of the person
 * at the computer, so there it runs only in CI.
 */
function desktopRunner(): string[] | null {
  if (process.platform === 'win32') return process.env.CI ? [] : null
  if (process.platform !== 'linux') return null
  const [display, bus] = [findProgram('xvfb-run'), findProgram('dbus-run-session')]
  if (display && bus) return [display, '-a', bus, '--']
  if (process.env.CI) throw new UserError('xvfb-run or dbus-run-session is not on the PATH.')
  return null
}

const BACKENDS: Backend[] = ['embedded', 'server']

/** Compiles the tests with the user's own environment and returns the test programs. */
function buildTests(names: string[]): string[] {
  const cargo = requireProgram('cargo', 'https://rustup.rs')
  const { status, stdout } = spawnSync(
    cargo, ['test', ...names.flatMap(name => ['--test', name]), '--no-run', '--message-format=json-render-diagnostics'],
    { cwd: RUST_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 256 * 1024 * 1024 },
  )
  if (status !== 0) throw new UserError('The integration tests did not compile.')
  const artifacts = stdout.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line))
  return names.map(name => {
    const executable = artifacts.find(({ reason, target }) => reason === 'compiler-artifact' && target.name === name)?.executable
    if (typeof executable !== 'string') throw new Error(`cargo did not report the test program ${name}.`)
    return executable
  })
}

await runCli(async () => {
  const missing = ['bd', 'openspec', 'dolt'].filter(name => !findProgram(name))
  if (missing.length > 0) {
    const message = `These programs are not on the PATH: ${missing.join(', ')}. See docs-site/contributing/testing.md.`
    if (process.env.CI) throw new UserError(message)
    return console.log(`Integration tests skipped. ${message}`)
  }

  const partName = process.env.INTEGRATION_PART
  if (partName && !Object.keys(PARTS).includes(partName)) throw new UserError(`INTEGRATION_PART is one of: ${Object.keys(PARTS).join(', ')}.`)
  const part = partName ? PARTS[partName] : { includes: () => true, args: [] }
  const desktop = desktopRunner()
  const names = [...PROJECT_TESTS, ...BD_TESTS, ...(desktop ? DESKTOP_TESTS : [])].filter(part.includes)
  const programs = new Map(buildTests(names).map((program, i) => [names[i], program]))
  const programsOf = (tests: string[]) => tests.flatMap(test => programs.get(test) ?? [])
  const failed: string[] = []
  const runAll = async (label: string, backend: Backend, names: string[], own: (data: TestData) => NodeJS.ProcessEnv, runner: string[] = []) => {
    const tests = programsOf(names)
    if (tests.length === 0) return
    console.log(`\nIntegration tests ${label}`)
    const data = createTestData({ backend })
    try {
      // The tests share one project or start many programs, so they run one after the other.
      const results = tests.map(test => {
        const [program, ...args] = [...runner, test, '--ignored', '--test-threads=1', ...part.args, ...process.argv.slice(2)]
        return spawnSync(program, args, { cwd: RUST_DIR, env: { ...data.env, ...own(data) }, stdio: 'inherit' })
      })
      if (results.some(({ status }) => status !== 0)) failed.push(label)
      const left = await leftoverProcesses(data.folder)
      if (left.length > 0) {
        console.error(`These programs outlived the tests:\n${left.join('\n')}`)
        failed.push(`${label} (programs left behind)`)
      }
    } finally {
      removeTestData(data.folder)
    }
  }

  if (desktop) await runAll('that open windows', 'embedded', DESKTOP_TESTS, ({ env }) => {
    // Windows checks that redirected known folders exist before giving their paths to Tauri.
    if (process.platform === 'win32') {
      mkdirSync(env.APPDATA!, { recursive: true })
      mkdirSync(env.LOCALAPPDATA!, { recursive: true })
    }
    return {}
  }, desktop)
  else console.log(`\nSkipped the tests that open windows (${DESKTOP_TESTS.join(', ')}): they need Linux with xvfb-run and dbus-run-session.`)

  for (const backend of BACKENDS) {
    await runAll(`with the ${backend} backend`, backend, PROJECT_TESTS, ({ project }) => ({
      BEADSPEC_TEST_PROJECT: project, BEADSPEC_TEST_BACKEND: backend,
    }))
  }
  await runAll('that create their own projects', 'embedded', BD_TESTS, ({ home }) => {
    // Inside the folder that is checked for programs left behind, and deleted.
    const temporary = join(home, 'tmp')
    mkdirSync(temporary, { recursive: true })
    return { BEADSPEC_TEST_BD: requireProgram('bd', 'https://github.com/gastownhall/beads'), TMPDIR: temporary, TEMP: temporary, TMP: temporary }
  })
  if (failed.length > 0) throw new UserError(`Integration tests failed: ${failed.join(', ')}`)
})
