import { spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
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

interface RunOptions {
  cwd: string
  env: NodeJS.ProcessEnv
  input?: string
}

/** Runs a program to the end and returns its output. Throws if it fails. */
export function run(program: string, args: string[], { cwd, env, input }: RunOptions): string {
  const result = spawnSync(program, args, {
    cwd, env, input: input ?? '', encoding: 'utf8', timeout: 600_000, maxBuffer: 256 * 1024 * 1024, windowsHide: true,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${program} ${args.join(' ')} failed (${result.signal ?? `exit code ${result.status}`}):\n${result.stderr}${result.stdout}`)
  }
  return result.stdout
}
