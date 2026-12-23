import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runBd } from '../trackers/bd.ts'
import { run } from './tools.ts'

let folder: string
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'beadspec-tools-test-')) })
afterEach(() => {
  vi.unstubAllEnvs()
  for (const name of readdirSync(folder).filter(name => name.startsWith('helper-'))) {
    try { process.kill(Number(name.slice('helper-'.length)), 'SIGKILL') } catch { /* It has ended. */ }
  }
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

/** A program that starts a helper. The helper keeps the output of the program open for a minute. */
function programWithHelper(last: string): string {
  const script = join(folder, 'program.mjs')
  writeFileSync(script, `
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
const helper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { stdio: 'inherit', cwd: ${JSON.stringify(tmpdir())}, windowsHide: true })
writeFileSync(${JSON.stringify(join(folder, 'helper-'))} + helper.pid, '')
writeFileSync(1, 'x'.repeat(200_000) + 'end')
writeFileSync(2, 'a warning')
${last}
`)
  return script
}

const ALL_OUTPUT = 'x'.repeat(200_000) + 'end'

describe('a program with a helper that outlives it', () => {
  it('run returns when the program ends', () => {
    const start = Date.now()
    expect(run(process.execPath, [programWithHelper('process.exit(0)')], { cwd: folder, env: process.env })).toBe(ALL_OUTPUT)
    expect(Date.now() - start).toBeLessThan(20_000)
  }, 90_000)

  it('run reports the exit code and the output of a failure', () => {
    expect(() => run(process.execPath, [programWithHelper('process.exit(3)')], { cwd: folder, env: process.env }))
      .toThrow(/failed \(exit code 3\):\na warningx+end$/)
  }, 20_000)

  describe('as bd', () => {
    const target = () => ({ project: folder, env: process.env, guard: { origin: 'http://127.0.0.1:9', attempts: [], close: async () => {} } })
    beforeEach(() => {
      const bin = join(folder, 'bin')
      mkdirSync(bin)
      // Windows needs special rights for links.
      if (process.platform === 'win32') copyFileSync(process.execPath, join(bin, 'bd.exe'))
      else symlinkSync(process.execPath, join(bin, 'bd'))
      vi.stubEnv('PATH', bin + delimiter + process.env.PATH)
    })

    it('runBd returns when bd ends', async () => {
      expect(await runBd(target(), [programWithHelper('process.exit(3)')])).toEqual({ code: 3, stdout: ALL_OUTPUT, stderr: 'a warning' })
    }, 20_000)

    it('runBd returns after the timeout', async () => {
      const result = await runBd(target(), [programWithHelper('setInterval(() => {}, 1000)')], { timeout: 3_000 })
      expect(result).toEqual({ code: null, stdout: ALL_OUTPUT, stderr: 'a warning' })
    }, 20_000)
  })
})

it('run passes the input and leaves no files behind', () => {
  vi.stubEnv(process.platform === 'win32' ? 'TEMP' : 'TMPDIR', folder)
  const script = "process.stdout.write(require('fs').readFileSync(0, 'utf8').toUpperCase())"
  expect(run(process.execPath, ['-e', script], { cwd: folder, env: process.env, input: 'größe\n' })).toBe('GRÖSSE\n')
  expect(run(process.execPath, ['-e', script], { cwd: folder, env: process.env })).toBe('')
  expect(readdirSync(folder)).toEqual([])
})
