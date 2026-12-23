import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runManagedChild, type ShutdownSignal } from './process.ts'
import { findProgram } from './tools.ts'

const PROCESS_MODULE = resolve(import.meta.dirname, 'process.ts')
const TS_RUNTIME = 'typescript' in process.features && process.features.typescript
  ? process.execPath
  : (findProgram('bun') ?? process.execPath)

let folder: string
const spawnedPids = new Set<number>()

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function waitForFile(path: string, timeoutMs = 5_000): Promise<string> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (existsSync(path)) {
      const content = readFileSync(path, 'utf8').trim()
      if (content) return content
    }
    await delay(25)
  }
  throw new Error(`Timed out waiting for ${path}`)
}

async function waitUntilDead(pid: number, timeoutMs = 5_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true
    await delay(25)
  }
  return !isAlive(pid)
}

function writeTreeScript(dir: string, { ignoreTerm = false, exitImmediately = false } = {}): string {
  const script = join(dir, 'child.mjs')
  const pidsFile = join(dir, 'pids.json')
  writeFileSync(script, `
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

${ignoreTerm ? "process.on('SIGTERM', () => {})" : ''}
const grandchild = spawn(process.execPath, ['-e', ${JSON.stringify(
    `${ignoreTerm ? "process.on('SIGTERM', () => {});" : ''} setInterval(() => {}, 1000);`,
  )}], { stdio: 'ignore' })
writeFileSync(${JSON.stringify(pidsFile)}, JSON.stringify({ child: process.pid, grandchild: grandchild.pid }))
${exitImmediately ? 'process.exit(0)' : 'setInterval(() => {}, 1000)'}
`)
  return script
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'beadspec-process-test-'))
})

afterEach(() => {
  for (const pid of spawnedPids) {
    try { process.kill(pid, 'SIGKILL') } catch {}
  }
  spawnedPids.clear()
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

describe('runManagedChild', () => {
  it('returns the child exit code and removes signal listeners on normal exit', async () => {
    const signals = new EventEmitter()
    const code = await runManagedChild(process.execPath, ['-e', 'process.exit(7)'], {
      stdio: 'ignore',
      signalSource: signals,
    })
    expect(code).toBe(7)
    expect(signals.listenerCount('SIGINT')).toBe(0)
    expect(signals.listenerCount('SIGTERM')).toBe(0)
    expect(signals.listenerCount('SIGHUP')).toBe(0)
  })

  it.each<ShutdownSignal>(['SIGINT', 'SIGTERM'])('stops both child and grandchild on %s', async signal => {
    const signals = new EventEmitter()
    const script = writeTreeScript(folder)
    const run = runManagedChild(process.execPath, [script], {
      stdio: 'ignore',
      graceMs: 2_000,
      signalSource: signals,
    })

    const { child, grandchild }: { child: number; grandchild: number } = JSON.parse(
      await waitForFile(join(folder, 'pids.json')),
    )
    spawnedPids.add(child)
    spawnedPids.add(grandchild)
    expect(isAlive(child)).toBe(true)
    expect(isAlive(grandchild)).toBe(true)

    signals.emit(signal, signal)
    const exitCode = await run
    expect(exitCode).toBe(0)
    expect(await waitUntilDead(child)).toBe(true)
    expect(await waitUntilDead(grandchild)).toBe(true)
    expect(signals.listenerCount(signal)).toBe(0)
  })

  it('escalates to a forced stop when a child ignores graceful termination', async () => {
    const signals = new EventEmitter()
    const script = writeTreeScript(folder, { ignoreTerm: true })
    const run = runManagedChild(process.execPath, [script], {
      stdio: 'ignore',
      graceMs: 250,
      signalSource: signals,
    })

    const { child, grandchild }: { child: number; grandchild: number } = JSON.parse(
      await waitForFile(join(folder, 'pids.json')),
    )
    spawnedPids.add(child)
    spawnedPids.add(grandchild)

    signals.emit('SIGTERM', 'SIGTERM')
    const exitCode = await run
    expect(exitCode).toBe(0)
    expect(await waitUntilDead(child)).toBe(true)
    expect(await waitUntilDead(grandchild)).toBe(true)
  })

  describe.skipIf(process.platform === 'win32')('POSIX process-group cleanup', () => {
    it('cleans up a lingering grandchild when the direct child exits on its own', async () => {
      const signals = new EventEmitter()
      const script = writeTreeScript(folder, { exitImmediately: true })
      const exitCode = await runManagedChild(process.execPath, [script], {
        stdio: 'ignore',
        graceMs: 1_000,
        signalSource: signals,
      })
      const { grandchild }: { child: number; grandchild: number } = JSON.parse(
        await waitForFile(join(folder, 'pids.json')),
      )
      spawnedPids.add(grandchild)
      expect(exitCode).toBe(0)
      expect(await waitUntilDead(grandchild)).toBe(true)
    })

    it.each<ShutdownSignal>(['SIGINT', 'SIGTERM'])('handles real OS %s sent to the wrapper process and runs finally cleanup', async signal => {
      const script = writeTreeScript(folder)
      const cleanedFlag = join(folder, 'cleaned')
      const wrapper = join(folder, 'wrapper.ts')
      writeFileSync(wrapper, `
import { writeFileSync } from 'node:fs'
import { runManagedChild } from ${JSON.stringify(PROCESS_MODULE)}

try {
  process.exitCode = await runManagedChild(process.execPath, [${JSON.stringify(script)}], {
    stdio: 'ignore',
    graceMs: 1_000,
  })
} finally {
  writeFileSync(${JSON.stringify(cleanedFlag)}, 'done')
}
`)
      const parent = spawn(TS_RUNTIME, [wrapper], { stdio: 'ignore' })
      if (parent.pid) spawnedPids.add(parent.pid)

      const { child, grandchild }: { child: number; grandchild: number } = JSON.parse(
        await waitForFile(join(folder, 'pids.json')),
      )
      spawnedPids.add(child)
      spawnedPids.add(grandchild)

      parent.kill(signal)
      const code = await new Promise<number | null>((resolve, reject) => {
        parent.once('error', reject)
        parent.once('exit', code => resolve(code))
      })

      expect(code).toBe(0)
      expect(existsSync(cleanedFlag)).toBe(true)
      expect(await waitUntilDead(child)).toBe(true)
      expect(await waitUntilDead(grandchild)).toBe(true)
    })
  })
})
