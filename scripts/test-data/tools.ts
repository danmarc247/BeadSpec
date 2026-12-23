import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync, statSync, unlinkSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

/** A problem the user can fix. Printed without a stack trace. */
export class UserError extends Error {}

/** Runs a command line tool and exits with 1 on failure. */
export async function runCli(main: () => void | Promise<void>) {
  try {
    await main()
  } catch (error) {
    const expected = error instanceof UserError || (error as NodeJS.ErrnoException).code?.startsWith('ERR_PARSE_ARGS')
    console.error(expected ? (error as Error).message : error)
    process.exitCode = 1
  }
}

/** Full path of a program on the PATH. npm installs programs as `.cmd` files on Windows. */
export function findProgram(name: string): string | null {
  const suffixes = process.platform === 'win32' ? ['.exe', '.cmd'] : ['']
  for (const folder of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const suffix of suffixes) {
      const path = join(folder, name + suffix)
      if (statSync(path, { throwIfNoEntry: false })?.isFile()) return path
    }
  }
  return null
}

export function requireProgram(name: string, url: string): string {
  return findProgram(name) ?? (() => { throw new UserError(`${name} was not found on the PATH. Install it first: ${url}`) })()
}

/** Running programs with `text` in their command line, as "ID command line". */
export function processesWith(text: string): string[] {
  const windows = process.platform === 'win32'
  const list = 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }'
  const { stdout, error } = windows
    ? spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', list], { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
    : spawnSync('ps', ['-A', '-ww', '-o', 'pid=,args='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (error) throw error
  const plain = (value: string) => (windows ? value.toLowerCase().replace(/\//g, '\\') : value)
  return stdout.split('\n').map(line => line.trim())
    .filter(line => plain(line).includes(plain(text)) && Number.parseInt(line, 10) !== process.pid)
}

/** A file without a name. It is gone when the last program that has it open ends. */
function openUnnamedFile(): number {
  const path = join(tmpdir(), `beadspec-output-${randomUUID()}`)
  const file = openSync(path, 'wx+', 0o600)
  unlinkSync(path)
  return file
}

export interface OutputFiles {
  /** For the `stdio` option of a new process. */
  stdio: [number, number, number]
  /** What the program has written so far. Complete when the program has ended. */
  read: () => { stdout: string; stderr: string }
  close: () => void
}

/**
 * Files for the input and output of a program. Node waits until a pipe is closed, and a helper process
 * that the program started keeps it open, even after the program ended or was stopped. A file never waits.
 */
export function openOutputFiles(input = ''): OutputFiles {
  const files: number[] = []
  const close = () => files.splice(0).forEach(file => closeSync(file))
  try {
    for (let i = 0; i < 3; i++) files.push(openUnnamedFile())
    const [stdin, stdout, stderr] = files
    // With a position, writing and reading do not move the place where the program reads and writes.
    const bytes = Buffer.from(input)
    for (let at = 0; at < bytes.length;) at += writeSync(stdin, bytes, at, bytes.length - at, at)
    return { stdio: [stdin, stdout, stderr], read: () => ({ stdout: readAll(stdout), stderr: readAll(stderr) }), close }
  } catch (error) {
    close()
    throw error
  }
}

function readAll(file: number): string {
  const bytes = Buffer.alloc(fstatSync(file).size)
  let length = 0
  while (length < bytes.length) {
    const count = readSync(file, bytes, length, bytes.length - length, length)
    if (count === 0) break
    length += count
  }
  return bytes.toString('utf8', 0, length)
}

interface RunOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  input?: string
}

/** Runs a program to the end and returns its output. Throws if it fails. */
export function run(program: string, args: string[], { cwd, env, input }: RunOptions): string {
  const files = openOutputFiles(input)
  try {
    const result = spawnSync(program, args, { cwd, env, stdio: files.stdio, timeout: 600_000, windowsHide: true })
    if (result.error) throw result.error
    const { stdout, stderr } = files.read()
    if (result.status !== 0) {
      throw new Error(`${program} ${args.join(' ')} failed (${result.signal ?? `exit code ${result.status}`}):\n${stderr}${stdout}`)
    }
    return stdout
  } finally {
    files.close()
  }
}
