// `bun run test:integration`: creates real projects and runs src-tauri/tests/integration.rs
// and the ignored tests of src-tauri/tests/mcp on them.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { createTestData, leftoverProcesses, removeTestData, type Backend } from './create.ts'
import { UserError, findProgram, requireProgram, runCli } from './tools.ts'

const RUST_DIR = resolve(import.meta.dirname, '../../src-tauri')
const TESTS = ['integration', 'mcp']
const BACKENDS: Backend[] = ['embedded', 'server']

/** Compiles the tests with the user's own environment and returns the test programs. */
function buildTests(): string[] {
  const cargo = requireProgram('cargo', 'https://rustup.rs')
  const { status, stdout } = spawnSync(
    cargo, ['test', ...TESTS.flatMap(name => ['--test', name]), '--no-run', '--message-format=json-render-diagnostics'],
    { cwd: RUST_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 256 * 1024 * 1024 },
  )
  if (status !== 0) throw new UserError('The integration tests did not compile.')
  const artifacts = stdout.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line))
  return TESTS.map(name => {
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

  const programs = buildTests()
  const failed: string[] = []
  for (const backend of BACKENDS) {
    console.log(`\nIntegration tests with the ${backend} backend`)
    const { folder, project, env } = createTestData({ backend })
    try {
      // The tests share one project, so they run one after the other.
      const results = programs.map(program => spawnSync(program, ['--ignored', '--test-threads=1', ...process.argv.slice(2)], {
        cwd: RUST_DIR,
        env: { ...env, BEADSPEC_TEST_PROJECT: project, BEADSPEC_TEST_BACKEND: backend },
        stdio: 'inherit',
      }))
      if (results.some(({ status }) => status !== 0)) failed.push(backend)
      const left = await leftoverProcesses(folder)
      if (left.length > 0) {
        console.error(`These programs outlived the tests:\n${left.join('\n')}`)
        failed.push(`${backend} (programs left behind)`)
      }
    } finally {
      removeTestData(folder)
    }
  }
  if (failed.length > 0) throw new UserError(`Integration tests failed: ${failed.join(', ')}`)
})
