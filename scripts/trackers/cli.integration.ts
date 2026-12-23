import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findProgram } from '../test-data/tools.ts'

it.skipIf(!findProgram('bd'))('starts connected mocks, runs bd commands, and removes everything at the end', async () => {
  const child = spawn(process.execPath, [join(import.meta.dirname, 'cli.ts')], { stdio: 'pipe', windowsHide: true })
  let output = ''
  child.stdout.setEncoding('utf8').on('data', (text: string) => { output += text })
  child.stderr.setEncoding('utf8').on('data', (text: string) => { output += text })
  const ended = new Promise<number | null>(done => child.on('close', done))
  const shows = (text: string) => expect.poll(() => output, { timeout: 100_000 }).toContain(text)
  try {
    await shows('Ready.')
    const folder = /^Project: (.+)$/m.exec(output)![1]
    expect(existsSync(folder)).toBe(true)
    const jira = /^jira +(http:\S+)/m.exec(output)![1]
    expect((await fetch(`${jira}/_mock/issues`)).status).toBe(200)

    child.stdin.write('jira status\n')
    await shows(`${jira}\n`)
    child.stdin.write('jira sync --pull --dry-run --json\n')
    await shows('"pulled": 6')
    child.stdin.write('config get jira.project\n')
    await shows('HRB')
    child.stdin.write('nonsense\n')
    await shows('bd ended with code 1')
    child.stdin.end()
    expect(await ended, output).toBe(0)
    expect(existsSync(folder)).toBe(false)
    await expect(fetch(jira)).rejects.toThrow()
  } finally {
    // Not `kill`: the program removes its project when the input ends.
    child.stdin.end()
    await ended
  }
})
