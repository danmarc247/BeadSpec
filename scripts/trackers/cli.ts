import { createInterface } from 'node:readline'
import { createTestData, removeTestData } from '../test-data/create.ts'
import { runCli } from '../test-data/tools.ts'
import { bdSettings, connect, linkBeads, runBd, startNetworkGuard, type BdProject } from './bd.ts'
import { TRACKER_IDS, startMock } from './mock.ts'

await runCli(async () => {
  if (process.argv.length > 2) {
    return console.log(`Usage: bun run mock:trackers

Starts a mock server for each issue tracker, and creates a disposable project that uses them.
Then type bd commands without "bd", such as: linear sync --pull --json
Ctrl+C stops the servers and deletes the project.`)
  }

  console.log('Creating a project and connecting it to the mock servers...')
  const mocks = await Promise.all(TRACKER_IDS.map(id => startMock(id)))
  const guard = await startNetworkGuard()
  const testData = createTestData()
  try {
    const target: BdProject = { ...testData, guard }
    for (const mock of mocks) {
      await connect(target, mock)
      await linkBeads(target, mock)
    }
    console.log(`\nProject: ${testData.project}\n`)
    for (const mock of mocks) console.log(`${mock.id.padEnd(8)}${mock.origin}`)
    console.log('\nReady. Type a bd command without "bd", such as: linear sync --pull --json')

    const extra = Object.assign({}, ...mocks.map(mock => bdSettings(mock.id, mock.endpoint).env))
    const input = createInterface({ input: process.stdin, output: process.stdout, prompt: 'bd ' })
    input.prompt()
    // Ends with Ctrl+C, Ctrl+D or the end of the input.
    for await (const line of input) {
      const args = line.trim().split(/\s+/).filter(Boolean)
      if (args.length > 0) {
        const { code, stdout, stderr } = await runBd(target, args, { extra })
        process.stdout.write(stdout + stderr)
        if (code !== 0) console.log(code === null ? 'bd was stopped after 2 minutes' : `bd ended with code ${code}`)
        for (const host of guard.attempts.splice(0)) console.log(`Blocked: bd tried to reach ${host}`)
      }
      input.prompt()
    }
  } finally {
    await Promise.all([...mocks, guard].map(server => server.close()))
    removeTestData(testData.folder)
  }
})
