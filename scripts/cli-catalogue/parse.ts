/** Reads the help of `gc` (cobra) and `openspec` (commander), and joins it with the reviewed entries. */

/** In the order of how careful one has to be, as in src-tauri/src/cli/catalogue.rs. */
export const RISKS = ['read', 'change', 'cost', 'publish', 'destructive'] as const
export const MODES = ['run', 'terminal', 'agent'] as const
export type Risk = (typeof RISKS)[number]
export type Mode = (typeof MODES)[number]

export interface Argument { name: string; required: boolean; many: boolean }
export interface Flag {
  name: string
  short: string | null
  kind: 'switch' | 'text' | 'number'
  many: boolean
  value_name: string | null
  default: string | null
  help: string
}
/** What a person decided about a command. */
export interface Policy {
  path: string
  group: string
  title: string
  risk: Risk
  riskyFlags: { flag: string; risk: Risk }[]
  /** Flags that make a command less risky, such as one that leaves sessions alone. */
  saferFlags?: { flag: string; risk: Risk }[]
  mode: Mode
  why: string
  secretFlags: string[]
  /** Values that the program accepts, when its help does not list them. */
  choices?: Record<string, string[]>
  /** False when the help lists --json but the command refuses it. */
  json?: false
  /**
   * What the program insists on, although its usage line calls it optional: `name`, `--flag` or
   * `name or --flag`. Without it, the flags whose help says “(required)”.
   */
  needs?: string[]
  /** Flags with which it never ends or reads from the keyboard. */
  terminalFlags?: string[]
  /** Flags with which a terminal command ends by itself. */
  runFlags?: string[]
  /** What one has to know before it runs. */
  note?: string
  /** Works on the whole computer, so no city is added. */
  scope?: 'machine'
  /** The arguments belong to another program and may be flags. */
  passthrough?: true
  /** Only reads files. It starts no database, also when the city is off. */
  filesOnly?: true
  /** The part of the app that offers the same with more help: a Gas City tab or `openspec`. */
  view?: string
}
export interface Command {
  path: string[]
  group: string
  title: string
  description: string
  usage: string
  examples: string[]
  risk: Risk
  mode: Mode
  why: string
  scope: 'project' | 'machine'
  json: boolean
  passthrough: boolean
  files_only: boolean
  view: string | null
  note: string | null
  args: Argument[]
  /** Of each group, at least one has to be there. Flags start with two hyphens. */
  needs: string[][]
  flags: (Flag & { risk: Risk | null; mode: Mode | null; choices: string[] })[]
  secret_flags: string[]
}

const HEADING = /^([A-Z][A-Za-z ]*):(?:\s+(.*))?$/
/** Set by the app or without use in a form. */
const NOT_OFFERED = new Set(['help', 'json-schema'])

/** The indented lines below each heading. The text before the first one has the key ''. */
function sections(help: string): Map<string, string[]> {
  const found = new Map<string, string[]>([['', []]])
  let current = ''
  for (const line of help.replace(/\r/g, '').split('\n')) {
    const [, heading, rest] = HEADING.exec(line) ?? []
    const isKnown = ['Usage', 'Examples', 'Flags', 'Options', 'Global Flags', 'Commands', 'Available Commands', 'Aliases', 'Arguments', 'Additional help topics'].includes(heading)
    if (isKnown) {
      current = heading
      found.set(current, rest ? [rest] : [])
    } else if (current !== '' && /^\S/.test(line)) {
      current = ''
      found.get('')!.push(line)
    } else found.get(current)!.push(line)
  }
  return found
}

const paragraph = (lines: string[] = []) => lines.join('\n').trim().replace(/\n{3,}/g, '\n\n')

export function subcommands(help: string): string[] {
  const all = sections(help)
  const lines = all.get('Available Commands') ?? all.get('Commands') ?? []
  return lines.flatMap(line => /^ {2}([a-z][\w-]*)/.exec(line)?.[1] ?? []).filter(name => name !== 'help')
}

function parseFlags(lines: string[]): Flag[] {
  const flags: Flag[] = []
  for (const line of lines) {
    const start = /^\s+(?:-(\w), )?--([\w-]+)(?:\[?=?"?\]?)?(?:[ =]([<[]?[\w.|:=-]+[>\]]?(?:\.\.\.)?))?(?: {2,}(.*))?$/.exec(line)
    if (!start) {
      const last = flags[flags.length - 1]
      if (last && line.trim()) last.help = `${last.help} ${line.trim()}`.trim()
      continue
    }
    const [, short, name, value, help = ''] = start
    flags.push({
      name, short: short ?? null, kind: !value ? 'switch' : /^u?int\d*$|^float/.test(value) ? 'number' : 'text',
      many: false, value_name: value?.replace(/[<>[\]]/g, '') ?? null, default: null, help,
    })
  }
  for (const flag of flags) {
    flag.many = flag.kind !== 'switch' && (/^(string(Array|Slice|s)|.*\.\.\.)$/.test(flag.value_name ?? '') || /\brepeatable\b/i.test(flag.help))
    const standard = /\(default:? "?(.*?)"?\)$/.exec(flag.help)?.[1]
    flag.default = (flag.kind === 'switch' && standard !== 'true') || !standard || standard === '[]' ? null : standard
  }
  // `--version` alone prints the version of the program. With a value, it is an option like others.
  return flags.filter(flag => !NOT_OFFERED.has(flag.name) && (flag.name !== 'version' || flag.kind !== 'switch'))
}

/** Whether a command that has subcommands also does something without one. */
export const runsItself = (help: string) => {
  const { flags, args, usage } = parseHelp(help)
  // `openspec config [options] [command]` only has options for what is below it.
  return !usage.includes('[command]') && (flags.length > 0 || args.length > 0)
}

export function parseHelp(help: string) {
  const all = sections(help)
  const usage = (all.get('Usage') ?? []).map(line => line.trim()).filter(Boolean)
  // `--name <name>` and `(--helper CMD | …)` are flags, which have their own list.
  const positional = (usage[0] ?? '').replace(/\([^)]*\)/g, '').replace(/\[-[^\]]*\]/g, '').replace(/--[\w-]+[ =]<[^>]*>/g, '')
  const ARGUMENT = /([<[])<?([\w][\w .|-]*?) ?(\.\.\.)?>?[>\]](\.\.\.)?/g
  /** Parts of the usage line that look like an argument but have an unknown form. */
  const unread = positional.replace(ARGUMENT, '').match(/\S*[<>[\]]\S*/g) ?? []
  const args = [...positional.matchAll(ARGUMENT)]
    .filter(([, , name]) => !['flags', 'options', 'command'].includes(name))
    .map(([, open, name, inside, after]) => ({ name: name.replace(/\|/g, ' or '), required: open === '<', many: Boolean(inside ?? after) }))
  const flags = parseFlags([...(all.get('Flags') ?? []), ...(all.get('Options') ?? [])])
  return { description: paragraph(all.get('')), usage: usage[0] ?? '', examples: (all.get('Examples') ?? []).map(line => line.trim()).filter(Boolean), args, flags, unread }
}

const bare = (flag: string) => flag.replace(/^-+/, '')

/** The risk of the command with a flag, if it is another one. Lowering it needs an entry of its own. */
function riskWith(policy: Policy, name: string): Risk | null {
  const listed = (flags: Policy['riskyFlags'] = []) => flags.find(risky => bare(risky.flag) === name)?.risk
  const risk = listed(policy.riskyFlags)
  if (risk && RISKS.indexOf(risk) > RISKS.indexOf(policy.risk)) return risk
  return listed(policy.saferFlags) ?? null
}

/** Every command with its reviewed entry. Throws one message with everything that does not fit. */
export function join(help: ReadonlyMap<string, string>, policies: readonly Policy[]): Command[] {
  const problems: string[] = []
  const byPath = new Map<string, Policy>()
  for (const policy of policies) {
    if (byPath.has(policy.path)) problems.push(`Two entries: ${policy.path}`)
    else if (!help.has(policy.path)) problems.push(`No such command: ${policy.path}`)
    byPath.set(policy.path, policy)
  }
  const commands = [...help].flatMap(([path, text]): Command[] => {
    const policy = byPath.get(path)
    if (!policy) {
      problems.push(`No reviewed entry: ${path}`)
      return []
    }
    const { args, flags, description, usage, examples, unread } = parseHelp(text)
    const known = new Set(flags.map(flag => flag.name))
    const say = (problem: string) => problems.push(`${path}: ${problem}`)
    for (const risk of [policy.risk, ...[...policy.riskyFlags, ...policy.saferFlags ?? []].map(flag => flag.risk)]) if (!RISKS.includes(risk)) say(`risk ${risk}`)
    for (const { flag, risk } of policy.saferFlags ?? []) if (RISKS.indexOf(risk) >= RISKS.indexOf(policy.risk)) say(`${flag} is not safer`)
    if (policy.filesOnly && policy.risk !== 'read') say('changes more than it reads')
    if (!MODES.includes(policy.mode)) say(`mode ${policy.mode}`)
    if (policy.mode !== 'run' && !policy.why.trim()) say('needs a reason')
    if (unread.length > 0) say(`cannot read ${unread.join(' ')} in its usage`)
    const secret = policy.secretFlags.map(bare)
    const needs = policy.needs?.map(group => group.split(' or ')) ?? flags.filter(flag => /\(required\)/i.test(flag.help)).map(flag => [`--${flag.name}`])
    for (const name of needs.flat()) if (name.startsWith('--') ? !known.has(bare(name)) || secret.includes(bare(name)) : !args.some(arg => arg.name === name)) say(`no argument ${name}`)
    if (!policy.title.trim() || !policy.group.trim()) say('needs a title and a group')
    for (const flag of [...[...policy.riskyFlags, ...policy.saferFlags ?? []].map(({ flag }) => flag), ...policy.secretFlags, ...policy.terminalFlags ?? [], ...policy.runFlags ?? [], ...Object.keys(policy.choices ?? {})]) if (!known.has(bare(flag))) say(`no flag ${flag}`)
    return [{
      path: path.split(' ').slice(1), group: policy.group, title: policy.title, description, usage, examples,
      risk: policy.risk, mode: policy.mode, why: policy.why, scope: policy.scope ?? 'project', json: known.has('json') && policy.json !== false, passthrough: policy.passthrough ?? false, files_only: policy.filesOnly ?? false,
      view: policy.view ?? null, note: policy.note ?? null, args, needs,
      flags: flags.filter(flag => !secret.includes(flag.name) && (flag.name !== 'json' || policy.json !== false)).map(flag => ({
        ...flag, risk: riskWith(policy, flag.name),
        mode: policy.terminalFlags?.map(bare).includes(flag.name) ? 'terminal' as const : policy.runFlags?.map(bare).includes(flag.name) ? 'run' as const : null, choices: policy.choices?.[flag.name] ?? [],
      })),
      secret_flags: secret,
    }]
  })
  if (problems.length) throw new Error(problems.join('\n'))
  return commands
}
