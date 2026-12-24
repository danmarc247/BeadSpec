// Records which subcommands and options the installed tools really have, for the test that checks
// every command shown in the in-app help.
//
//   node scripts/help/record-cli.mjs          read `--help` again for the commands in the list
//
// To show a new command in the help, add it to COMMANDS and run this. Only names are kept, never
// the tools' own help texts: GitNexus is under a noncommercial licence. Help output needs no
// project, and the tools run with a temporary home folder, so nothing of yours is read or changed.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const COMMANDS = {
  bd: [
    'blocked', 'close', 'comments add', 'create', 'dep add', 'dep tree', 'doctor', 'dolt pull', 'dolt push',
    'formula list', 'history', 'github sync', 'gitlab sync', 'human dismiss', 'human list', 'human respond', 'init', 'jira', 'jira sync', 'linear sync', 'label add', 'lint', 'list',
    'migrate schema', 'mol pour', 'orphans', 'preflight', 'ready', 'reopen', 'show', 'stale', 'update',
  ],
  openspec: ['archive', 'init', 'instructions', 'lifecycle actions', 'list', 'new change', 'preset update', 'schema validate', 'schemas', 'show', 'status', 'store list', 'validate', 'workset list'],
  gc: [
    'cities', 'config explain', 'config show', 'convoy list', 'convoy status', 'costs', 'doctor', 'import check', 'import list', 'import status', 'init', 'mail inbox', 'mail send',
    'order check', 'order list', 'register', 'resume', 'rig add', 'rig list', 'rig remove', 'session attach', 'session list', 'session peek',
    'sling', 'start', 'status', 'stop', 'storage status', 'supervisor start', 'supervisor status', 'supervisor uninstall', 'suspend',
  ],
  gitnexus: ['analyze', 'clean', 'context', 'doctor', 'impact', 'list', 'serve', 'status'],
}

const OUTPUT = fileURLToPath(new URL('../../src/lib/help/__fixtures__/cli.json', import.meta.url))

const home = mkdtempSync(join(tmpdir(), 'beadspec-help-'))
const env = {
  ...process.env,
  HOME: home, USERPROFILE: home, GC_HOME: join(home, '.gc'), GITNEXUS_HOME: join(home, '.gitnexus'),
  XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'),
  XDG_CACHE_HOME: join(home, 'cache'), XDG_STATE_HOME: join(home, 'state'),
  DO_NOT_TRACK: '1', GITNEXUS_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1',
}

function run(tool, args) {
  // npm installs .cmd files on Windows, which need a shell. All arguments come from the list above.
  const result = spawnSync(tool, args, { cwd: home, env, encoding: 'utf8', shell: process.platform === 'win32' })
  if (result.error) throw new Error(`${tool} did not run: ${result.error.message}`)
  if (result.status !== 0) throw new Error(`${tool} ${args.join(' ')} failed: ${result.stderr}`)
  return result.stdout
}

try {
  mkdirSync(env.GC_HOME, { recursive: true })
  const recorded = {}
  for (const [tool, commands] of Object.entries(COMMANDS)) {
    const version = run(tool, tool === 'gc' ? ['version'] : ['--version']).match(/\d+\.\d+\.\d+/)?.[0]
    if (!version) throw new Error(`${tool} printed no version`)
    const options = {}
    for (const command of commands) {
      const words = command.split(' ')
      const help = run(tool, [...words, '--help'])
      // An unknown subcommand prints the help of its parent, with exit code 0.
      const usage = new RegExp(`Usage:\\s+${[tool, ...words].join('\\s+')}\\b`)
      if (!usage.test(help)) throw new Error(`${tool} has no command "${command}"`)
      const names = help.split('\n').flatMap(line => line.match(/^\s+(?:-\w, )?(--[a-z][\w-]*)/)?.[1] ?? [])
      options[command] = [...new Set(names)].sort()
    }
    recorded[tool] = { version, options }
  }
  writeFileSync(OUTPUT, JSON.stringify(recorded, null, 2) + '\n')
  console.log(`Recorded ${Object.entries(recorded).map(([tool, { version }]) => `${tool} ${version}`).join(', ')}`)
} finally {
  rmSync(home, { recursive: true, force: true })
}
