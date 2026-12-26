// Linux benchmark. Run with node scripts/test-data/scale.ts /path/to/beadspec-server [runs]
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { createTestData, removeTestData, type TestData } from './create.ts'

const issueId = 'harbor-x0'

function profileCli({ project, env }: TestData) {
  // Match the embedded reads. Drain stdout without retaining another copy of the full issue list.
  for (const args of [
    ['list', '--json', '--all', '--limit', '0', '--include-templates', '--include-gates', '--include-infra', '--readonly'],
    ['show', issueId, '--json', '--brief-deps', '--include-dependents', '--readonly'],
  ]) {
    const start = performance.now()
    execFileSync('bd', args, { cwd: project, env, timeout: 120_000, stdio: ['ignore', 'ignore', 'inherit'] })
    console.log('bd', args[0], Math.round(performance.now() - start), 'ms')
  }
}

async function benchmark(program: string, { project, home, env }: TestData, run: number) {
  for (let i = 0; i < 3000; i++) {
    const dir = join(project, 'openspec', 'specs', `sample-${i}`)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'spec.md'), `# Sample ${i}\n\n## Purpose\nExercise spec discovery.\n`)
  }
  const server = spawn(program, ['--project', project, '--port', '0'], {
    env, cwd: home, stdio: ['ignore', 'pipe', 'inherit'], timeout: 300_000,
  })
  const exit = once(server, 'exit')
  try {
    let url = ''
    let token = ''
    for await (const line of createInterface({ input: server.stdout })) {
      if (line.includes('server listening on')) url = line.split(' ').pop() ?? ''
      if (line.startsWith('Session token:')) { token = line.slice(14).trim(); break }
    }
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(url) || !token) throw new Error('Server did not start')
    async function read(command: string, args = {}) {
      const start = performance.now()
      const response = await fetch(`${url}/api/invoke/${command}`, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120_000),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath: project, ...args }),
      })
      const body = await response.text()
      const { status, error, data } = JSON.parse(body)
      if (!response.ok || status !== 'ok') throw new Error(error ?? command)
      const peak = readFileSync(`/proc/${server.pid}/status`, 'utf8').match(/^VmHWM:\s*(.*)$/m)?.[1]
      console.log(command, Math.round(performance.now() - start), 'ms,', Buffer.byteLength(body), 'bytes, server peak', peak)
      return data
    }
    for (const phase of ['cold', 'warm']) {
      console.log(phase)
      if ((await read('list_tasks')).tasks.length < 100_000) throw new Error('Missing issues')
      if ((await read('read_main_specs')).length < 3000) throw new Error('Missing specifications')
    }
    const matches = await read('search_tasks', { query: issueId })
    if (matches[0]?.id !== issueId || matches.length > 20) throw new Error('Missing or unbounded search results')
    const summaries = await read('get_task_summaries', { ids: [issueId, issueId, 'harbor-missing'] })
    if (summaries.tasks.length !== 1 || summaries.tasks[0].id !== issueId || summaries.missing[0] !== 'harbor-missing') {
      throw new Error('Incorrect issue summaries')
    }
    const title = `Updated during benchmark run ${run}`
    const start = performance.now()
    execFileSync('bd', ['update', issueId, '--title', title], { cwd: project, env, timeout: 120_000 })
    console.log('bd update', Math.round(performance.now() - start), 'ms')
    for (let i = 0; i < 20; i++) {
      const detail = await read('get_task', { issueId })
      if ((detail.task ?? detail).title === title) break
      if (i === 19) throw new Error('Edit was not reflected in issue detail')
      await delay(500)
    }
    console.log('Edit visible in detail after', Math.round(performance.now() - start), 'ms')
    for (let attempt = 0; attempt < 10; attempt++) {
      const { tasks } = await read('list_tasks')
      if (tasks.length < 100_000) throw new Error('Missing issues after edit')
      if (tasks.some((task: { id: string, title: string }) => task.id === issueId && task.title === title)) {
        console.log('Edit visible in list after', Math.round(performance.now() - start), 'ms')
        return
      }
      await delay(1000)
    }
    throw new Error('Edit was not reflected in issue list')
  } finally {
    server.kill()
    await exit
  }
}

const program = resolve(process.argv[2] ?? 'src-tauri/target/release/beadspec-server')
const runs = Number(process.argv[3] ?? 1)
if (!Number.isSafeInteger(runs) || runs < 1) throw new Error('Runs must be a positive integer')
execFileSync(program, ['--version'])
const fixture = createTestData({ issues: 100_000, changes: 3000 })
try {
  for (let run = 1; run <= runs; run++) {
    console.log('Run', run)
    await benchmark(program, fixture, run)
    profileCli(fixture)
  }
} finally {
  removeTestData(fixture.folder)
}
