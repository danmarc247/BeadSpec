// Runs src-tauri/tests/trackers.rs, BeadSpec+'s own reader, against the mock servers.
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { TRACKER_TESTS } from '../test-data/rust-tests.ts'
import { findProgram } from '../test-data/tools.ts'
import { MOCK_TOKEN, TRACKER_IDS, startMock, type TrackerMock } from './mock.ts'

const cargo = findProgram('cargo')
if (!cargo && process.env.CI) throw new Error('cargo is not on the PATH')

/** The servers of companies: in a folder, with subgroups, or with another address for the API. */
const OWN_SERVERS = [
  { id: 'gitlab', options: { folder: '/gitlab', project: 'harbor-example/apps/harbor' }, project: 'harbor-example/apps/harbor' },
  { id: 'github', options: { folder: '/api/v3', enterprise: true }, project: 'harbor-example/harbor' },
  { id: 'jira', options: { folder: '/jira', dataCenter: true }, project: 'HRB' },
] as const

let mocks: TrackerMock[] = []
let own: TrackerMock[] = []
// Small pages: every list of issues needs more than one request.
beforeAll(async () => {
  mocks = await Promise.all(TRACKER_IDS.map(id => startMock(id, { pageSize: 4 })))
  own = await Promise.all(OWN_SERVERS.map(({ id, options }) => startMock(id, { pageSize: 4, ...options })))
})
afterAll(() => Promise.all([...mocks, ...own].map(mock => mock.close())))

// The first run compiles the app.
it.skipIf(!cargo)('reads every tracker', { timeout: 1_200_000 }, async () => {
  const settings = {
    token: MOCK_TOKEN, ...Object.fromEntries(mocks.map(mock => [mock.id, mock.origin])),
    own: own.map(({ id, origin }, index) => ({ kind: id, address: origin, project: OWN_SERVERS[index].project, account: '' })),
  }
  const code = await new Promise<number | null>((done, failed) => {
    // Without blocking, because the mocks are in this process.
    const child = spawn(cargo!, ['test', ...TRACKER_TESTS.flatMap(name => ['--test', name]), '--', '--ignored', '--test-threads=1'], {
      cwd: resolve(import.meta.dirname, '../../src-tauri'),
      env: { ...process.env, BEADSPEC_TEST_TRACKERS: JSON.stringify(settings) },
      stdio: ['ignore', 'inherit', 'inherit'],
    })
    child.on('error', failed)
    child.on('close', done)
  })
  expect(code).toBe(0)
})
