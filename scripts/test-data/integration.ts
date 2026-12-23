// `bun run test:integration`: creates real projects and runs src-tauri/tests/integration.rs
// and the ignored tests of src-tauri/tests/mcp on them. Then runs the tests that create their own
// projects. rust-tests.ts lists them all.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createTestData, leftoverProcesses, removeTestData, type Backend, type TestData } from './create.ts'
import { BD_TESTS, PROJECT_TESTS } from './rust-tests.ts'
import { UserError, findProgram, requireProgram, runCli } from './tools.ts'

const RUST_DIR = resolve(import.meta.dirname, '../../src-tauri')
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

  const programs = buildTests([...PROJECT_TESTS, ...BD_TESTS])
  const failed: string[] = []
  const runAll = async (label: string, backend: Backend, tests: string[], own: (data: TestData) => NodeJS.ProcessEnv) => {
    console.log(`\nIntegration tests ${label}`)
    const data = createTestData({ backend })
    try {
      // The tests share one project or start many programs, so they run one after the other.
      const results = tests.map(test => spawnSync(test, ['--ignored', '--test-threads=1', ...process.argv.slice(2)], {
        cwd: RUST_DIR,
        env: { ...data.env, ...own(data) },
        stdio: 'inherit',
      }))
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

  for (const backend of BACKENDS) {
    await runAll(`with the ${backend} backend`, backend, programs.slice(0, PROJECT_TESTS.length), ({ project }) => ({
      BEADSPEC_TEST_PROJECT: project, BEADSPEC_TEST_BACKEND: backend,
    }))
  }
  await runAll('that create their own projects', 'embedded', programs.slice(PROJECT_TESTS.length), ({ home }) => {
    // Inside the folder that is checked for programs left behind, and deleted.
    const temporary = join(home, 'tmp')
    mkdirSync(temporary, { recursive: true })
    return { BEADSPEC_TEST_BD: requireProgram('bd', 'https://github.com/gastownhall/beads'), TMPDIR: temporary, TEMP: temporary, TMP: temporary }
  })
  if (failed.length > 0) throw new UserError(`Integration tests failed: ${failed.join(', ')}`)
})
