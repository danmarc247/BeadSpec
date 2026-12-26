// Linux benchmark. Run with node scripts/test-data/scale.ts /path/to/beadspec-server
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { createTestData, removeTestData, type TestData } from './create.ts'

async function benchmark(program: string, { project, home, env }: TestData) {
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
    const issueId = 'harbor-x0'
    const title = 'Updated during the benchmark'
    const start = performance.now()
    execFileSync('bd', ['update', issueId, '--title', title], { cwd: project, env, timeout: 30_000 })
    for (let i = 0; i < 20; i++) {
      const detail = await read('get_task', { issueId })
      if ((detail.task ?? detail).title === title) {
        console.log('Edit visible after', Math.round(performance.now() - start), 'ms')
        return
      }
      await delay(500)
    }
    throw new Error('Edit was not reflected in issue detail')
  } finally {
    server.kill()
    await exit
  }
}

const program = resolve(process.argv[2] ?? 'src-tauri/target/release/beadspec-server')
execFileSync(program, ['--version'])
const fixture = createTestData({ issues: 100_000, changes: 3000 })
try {
  await benchmark(program, fixture)
} finally {
  removeTestData(fixture.folder)
}
