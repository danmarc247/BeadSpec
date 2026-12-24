import { describe, expect, it } from 'vitest'
import { join, parseHelp, runsItself, subcommands, type Policy } from './parse'

const COBRA = `Send a message.

Second paragraph.

Usage:
  gc mail send [<to>] [<body>] [flags]

Examples:
  gc mail send mayor "Build is green"

Flags:
      --dedup string     suppress the send
                         while one is there
  -h, --help             help for send
      --json             emit JSONL result
      --limit int        maximum messages (default 100)
  -m, --message string   message body text
      --include stringArray   pack source (repeatable)

Global Flags:
      --city string                       path to the city directory
      --json-schema string[="manifest"]   emit JSON Schema
`
const COMMANDER = `Usage: openspec preset add [options] <preset...> <repo-or-path>

Link presets from a repo or a local folder

Options:
  -y, --yes       Skip confirmation prompts
  --no-validate   Skip validation (not recommended, requires
                  confirmation)
  --store <id>    Store id
  --member <member>  Member folder; repeatable, first is the primary (default: [])
  -h, --help      display help for command
`

describe('reading help', () => {
  it('offers a version to choose, and not the switch that prints the version', () => {
    const flags = (line: string) => parseHelp(`Usage:\n  gc x [flags]\n\nFlags:\n${line}\n`).flags.map(({ name, kind }) => [name, kind])
    expect(flags('      --version string   release version')).toEqual([['version', 'text']])
    expect(flags('  -V, --version          output the version number')).toEqual([])
  })

  it('reads the arguments and flags of gc', () => {
    const help = parseHelp(COBRA)
    expect(help.description).toBe('Send a message.\n\nSecond paragraph.')
    expect(help.args).toEqual([{ name: 'to', required: false, many: false }, { name: 'body', required: false, many: false }])
    expect(help.flags).toEqual([
      { name: 'dedup', short: null, kind: 'text', many: false, value_name: 'string', default: null, help: 'suppress the send while one is there' },
      { name: 'json', short: null, kind: 'switch', many: false, value_name: null, default: null, help: 'emit JSONL result' },
      { name: 'limit', short: null, kind: 'number', many: false, value_name: 'int', default: '100', help: 'maximum messages (default 100)' },
      { name: 'message', short: 'm', kind: 'text', many: false, value_name: 'string', default: null, help: 'message body text' },
      { name: 'include', short: null, kind: 'text', many: true, value_name: 'stringArray', default: null, help: 'pack source (repeatable)' },
    ])
  })

  it('reads the arguments and flags of openspec', () => {
    const help = parseHelp(COMMANDER)
    expect(help.description).toBe('Link presets from a repo or a local folder')
    expect(help.args).toEqual([{ name: 'preset', required: true, many: true }, { name: 'repo-or-path', required: true, many: false }])
    expect(help.flags.map(flag => [flag.name, flag.short, flag.kind, flag.many])).toEqual([
      ['yes', 'y', 'switch', false], ['no-validate', null, 'switch', false], ['store', null, 'text', false], ['member', null, 'text', true],
    ])
    expect(help.flags[1].help).toBe('Skip validation (not recommended, requires confirmation)')
  })

  it('lists subcommands without help and aliases', () => {
    expect(subcommands('X\n\nAvailable Commands:\n  add         Add\n  help        Help\n\nFlags:\n  -h, --help')).toEqual(['add'])
    expect(subcommands('Usage: x\n\nCommands:\n  list|ls [options]  List\n                     more text\n  open <name>  Open\n')).toEqual(['list', 'open'])
  })
})

describe('reading usage lines', () => {
  const args = (usage: string) => parseHelp(`X\n\nUsage:\n  ${usage}\n`).args.map(arg => `${arg.name}${arg.required ? '' : '?'}${arg.many ? '*' : ''}`)
  it.each([
    ['gc agent add --name <name> [flags]', []],
    ['gc import credential add <match> (--helper CMD | --token-file PATH) [--username NAME] [--global] [flags]', ['match']],
    ['gc mail reply <id> [-s subject] [-m body] [flags]', ['id']],
    ['gc pack release stamp <registry.toml> <pack-name> [flags]', ['registry.toml', 'pack-name']],
    ['gc order sweep-tracking [order ...] [flags]', ['order?*']],
    ['gc hook run -- <gc args...> [flags]', ['gc args*']],
    ['gc bd [bd-args...] [flags]', ['bd-args?*']],
    ['gc unregister [path|name] [flags]', ['path or name?']],
    ['gc graph <bead-ids|convoy-id...> [flags]', ['bead-ids or convoy-id*']],
  ])('%s', (usage, expected) => expect(args(usage)).toEqual(expected))

  it('knows a group that also runs on its own', () => {
    expect(runsItself('Usage:\n  gc events [flags]\n  gc events [command]\n\nAvailable Commands:\n  rotate  Rotate\n\nFlags:\n      --follow   follow\n')).toBe(true)
    expect(runsItself('Usage:\n  gc rig [flags]\n  gc rig [command]\n\nAvailable Commands:\n  add  Add\n\nFlags:\n  -h, --help   help\n')).toBe(false)
    expect(runsItself('Usage: openspec config [options] [command]\n\nOptions:\n  --scope <scope>  Scope\n\nCommands:\n  list  List\n')).toBe(false)
  })
})

describe('joining the reviewed entries', () => {
  const policy: Policy = { path: 'gc mail send', group: 'Mail', title: 'Send a message', risk: 'change', riskyFlags: [{ flag: '--all', risk: 'cost' }], mode: 'run', why: '', secretFlags: [] }
  const help = new Map([['gc mail send', `${COBRA.replace('      --dedup', '      --all              everyone\n      --dedup')}`]])

  it('adds the risk of a flag', () => {
    const [command] = join(help, [policy])
    expect(command.flags.find(flag => flag.name === 'all')?.risk).toBe('cost')
    expect(command).toMatchObject({ path: ['mail', 'send'], risk: 'change', group: 'Mail', json: true })
  })

  it('ignores a flag that is less risky than the command', () => {
    const [command] = join(help, [{ ...policy, risk: 'destructive' }])
    expect(command.flags.find(flag => flag.name === 'all')?.risk).toBeNull()
  })

  it('lowers the risk only for a flag that was reviewed for it', () => {
    const softer: Policy = { ...policy, risk: 'destructive', riskyFlags: [], saferFlags: [{ flag: '--all', risk: 'change' }] }
    expect(join(help, [softer])[0].flags.find(flag => flag.name === 'all')?.risk).toBe('change')
    expect(() => join(help, [{ ...softer, risk: 'change' }])).toThrow('--all is not safer')
  })

  it('marks what only reads files', () => {
    expect(join(help, [{ ...policy, risk: 'read', filesOnly: true }])[0].files_only).toBe(true)
    expect(() => join(help, [{ ...policy, filesOnly: true }])).toThrow('changes more than it reads')
  })

  it('names what is missing, unknown or invalid', () => {
    expect(() => join(help, [])).toThrow('No reviewed entry: gc mail send')
    expect(() => join(help, [policy, { ...policy, path: 'gc gone' }])).toThrow('No such command: gc gone')
    expect(() => join(help, [policy, policy])).toThrow('Two entries: gc mail send')
    expect(() => join(help, [{ ...policy, risk: 'harmless' as 'read' }])).toThrow('gc mail send: risk')
    expect(() => join(help, [{ ...policy, mode: 'agent' }])).toThrow('gc mail send: needs a reason')
    expect(() => join(help, [{ ...policy, riskyFlags: [{ flag: '--gone', risk: 'cost' }] }])).toThrow('gc mail send: no flag --gone')
  })

  it('marks what the program insists on', () => {
    expect(join(help, [policy])[0].needs).toEqual([])
    expect(join(help, [{ ...policy, needs: ['to or --all', '--dedup'] }])[0].needs).toEqual([['to', '--all'], ['--dedup']])
    const marked = new Map([...help].map(([path, text]) => [path, text.replace(/(--dedup .*)/, '$1 (required)')]))
    expect(join(marked, [policy])[0].needs).toEqual([['--dedup']])
    expect(() => join(help, [{ ...policy, needs: ['who'] }])).toThrow('gc mail send: no argument who')
  })

  it('stops at a usage line that it cannot read', () => {
    const odd = new Map([['gc mail send', 'X\n\nUsage:\n  gc mail send <a/b> [flags]\n']])
    expect(() => join(odd, [{ ...policy, riskyFlags: [] }])).toThrow('cannot read <a/b> in its usage')
  })

  it('leaves out --json where the program refuses it', () => {
    const [command] = join(help, [{ ...policy, json: false }])
    expect(command.json).toBe(false)
    expect(command.flags.some(flag => flag.name === 'json')).toBe(false)
  })

  it('knows flags that change how a command runs', () => {
    const [command] = join(help, [{ ...policy, terminalFlags: ['--limit'], runFlags: ['--dedup'] }])
    expect(Object.fromEntries(command.flags.map(flag => [flag.name, flag.mode]))).toMatchObject({ limit: 'terminal', dedup: 'run', all: null })
  })

  it('leaves out a flag that takes a secret but says so', () => {
    const [command] = join(help, [{ ...policy, secretFlags: ['--message'] }])
    expect(command.flags.some(flag => flag.name === 'message')).toBe(false)
    expect(command.secret_flags).toEqual(['message'])
  })
})
