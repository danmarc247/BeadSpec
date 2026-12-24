/**
 * Writes src-tauri/src/cli/{gc,openspec}.json from the installed programs and policy/*.json.
 *
 *   node scripts/cli-catalogue/cli.ts          write
 *   node scripts/cli-catalogue/cli.ts --check  fail when the files are not what the programs say
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join, runsItself, subcommands, type Policy } from './parse.ts'

const env = { ...process.env, DO_NOT_TRACK: '1', GC_DISABLE_USAGE_METRICS: '1', OPENSPEC_TELEMETRY: '0', NO_COLOR: '1', COLUMNS: '100' }

function ask(program: string, args: string[]): string {
  return execFileSync(program, args, { cwd: tmpdir(), env, encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
}

/** The help of every command that does something. */
export function readHelp(program: string, path: string[] = []): Map<string, string> {
  // `gc bd --help` is passed on to bd.
  const help = ask(program, program === 'gc' ? ['help', ...path] : [...path, '--help'])
  const below = subcommands(help)
  const isCommand = path.length > 0 && (below.length === 0 || runsItself(help))
  const own: [string, string][] = isCommand ? [[[program, ...path].join(' '), help]] : []
  return new Map([...own, ...below.flatMap(name => [...readHelp(program, [...path, name])])])
}

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url))

function main() {
  const isCheck = process.argv.includes('--check')
  let isStale = false
  for (const program of ['gc', 'openspec']) {
    const version = /\d+\.\d+\.\d+/.exec(ask(program, program === 'gc' ? ['version'] : ['--version']))?.[0]
    if (!version) throw new Error(`${program} did not name its version`)
    const policies = JSON.parse(readFileSync(file(`./policy/${program}.json`), 'utf8')) as Policy[]
    const text = `${JSON.stringify({ program, version, commands: join(readHelp(program), policies) }, null, 1)}\n`
    const target = file(`../../src-tauri/src/cli/${program}.json`)
    if (!isCheck) writeFileSync(target, text)
    else if (readFileSync(target, 'utf8') !== text) {
      isStale = true
      console.error(`${program} ${version} does not match src-tauri/src/cli/${program}.json. Run: node scripts/cli-catalogue/cli.ts`)
    }
    console.log(`${program} ${version}: ${JSON.parse(text).commands.length} commands`)
  }
  if (isStale) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
