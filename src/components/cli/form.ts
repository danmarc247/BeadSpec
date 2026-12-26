import type { CliArgument, CliCommand, CliFlag, CliProgram, CliRequest_Deserialize, CliRisk } from '../../bindings'

/** What is entered for one command. A field with several values has one per line. */
export interface CliDraft {
  args: Record<string, string>
  flags: Record<string, string>
}

/** Where the commands run. */
export interface CliPlace {
  projectPath: string | null
  cityPath?: string | null
  context?: string | null
  rig?: string | null
}

export const NO_DRAFT: CliDraft = { args: {}, flags: {} }

const LONG_TEXT = /message|body|description|prompt|goal|note|reason|title-and-body|text$/

/** Fields for text that can have several lines, which is one value. */
export const isLongText = (name: string) => LONG_TEXT.test(name)

function values(field: CliArgument | CliFlag, text: string): string[] {
  if (field.many && !isLongText(field.name)) return text.split('\n').map(line => line.trim()).filter(Boolean)
  return text === '' ? [] : [text]
}

const quoted = (name: string) => `“${labelOf(name)}”`

/** What the program insists on, as text: one part for each group. */
export const needsOf = (groups: readonly string[][]) => groups.map(group => group.map(quoted).join(' or '))

export const isNeeded = (command: CliCommand, name: string) => command.needs.some(group => group.length === 1 && group[0] === name)

/** Says what is missing, or null. In a terminal the program can ask. The backend checks everything again. */
export function missing(command: CliCommand, draft: CliDraft, inTerminal = false): string | null {
  const isEmpty = (arg: CliArgument) => values(arg, draft.args[arg.name] ?? '').length === 0
  const has = (name: string) => name.startsWith('--')
    ? !['', 'false', undefined].includes(draft.flags[name.slice(2)])
    : command.args.some(arg => arg.name === name && !isEmpty(arg))
  const groups = inTerminal ? [] : command.needs.filter(group => !group.some(has))
  const all = [...command.args.filter(arg => arg.required && isEmpty(arg)).map(arg => quoted(arg.name)), ...needsOf(groups)]
  return all.length ? `Enter or choose ${all.join(' and ')} first.` : null
}

/** Whether the command, with these options, needs a terminal. */
export function opensTerminal(command: CliCommand, draft: CliDraft): boolean {
  const inUse = command.flags.filter(flag => draft.flags[flag.name] && draft.flags[flag.name] !== 'false')
  return inUse.some(flag => flag.mode === 'terminal') || (command.mode === 'terminal' && !inUse.some(flag => flag.mode === 'run'))
}

const LEVELS: readonly CliRisk[] = ['read', 'change', 'cost', 'publish', 'destructive']
const isWorse = (one: CliRisk, other: CliRisk) => LEVELS.indexOf(one) > LEVELS.indexOf(other)

/** What the command can do with these values. The same rules as in the backend, which decides. */
export function riskOf(command: CliCommand, draft: CliDraft): CliRisk {
  // With arguments, a script of a pack can do something else.
  if (command.scope === 'pack' && command.args.some(arg => values(arg, draft.args[arg.name] ?? '').length > 0)) return 'destructive'
  const risks = command.flags.filter(flag => draft.flags[flag.name] && draft.flags[flag.name] !== 'false').flatMap(flag => flag.risk ?? [])
  const safest = risks.filter(risk => isWorse(command.risk, risk)).reduce((one, other) => (isWorse(one, other) ? other : one), command.risk)
  return risks.filter(risk => !isWorse(command.risk, risk)).reduce((one, other) => (isWorse(other, one) ? other : one), safest)
}

/** The project or city whose permission counts. A saved remote city has none. */
export const addressOf = (place: CliPlace) => place.context ? null : place.cityPath ?? place.projectPath

export function toRequest(program: CliProgram, command: CliCommand, draft: CliDraft, place: CliPlace, terminal = false): CliRequest_Deserialize {
  return {
    program,
    command: command.path,
    args: command.args.map(arg => values(arg, draft.args[arg.name] ?? '')),
    flags: command.flags.flatMap(flag => {
      const text = draft.flags[flag.name]
      if (!text) return []
      if (flag.kind === 'switch') return [{ name: flag.name, values: text === 'false' ? ['false'] : [] }]
      return [{ name: flag.name, values: values(flag, text) }]
    }),
    project_path: place.projectPath,
    city_path: place.cityPath ?? null,
    context: place.context ?? null,
    rig: place.rig || null,
    terminal,
  }
}

/** `issue-id` as “Issue id”. */
export function labelOf(name: string): string {
  const words = name.replace(/[-_.]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export const RISKS: Record<CliRisk, { label: string; tone: 'neutral' | 'info' | 'warning' | 'danger'; explains: string }> = {
  read: { label: 'Only reads', tone: 'neutral', explains: 'It changes nothing.' },
  change: { label: 'Changes something', tone: 'info', explains: 'It changes files or settings.' },
  cost: { label: 'Can cost money', tone: 'warning', explains: 'Agents may start to work with your account at the model provider.' },
  publish: { label: 'Leaves this computer', tone: 'warning', explains: 'It sends something to another service, where others may see it.' },
  destructive: { label: 'Cannot be undone', tone: 'danger', explains: 'It deletes, overwrites or stops something. BeadSpec+ cannot undo it.' },
}

/** JSON with line breaks. Anything else stays as it is. */
export function readable(output: string): string {
  try {
    return JSON.stringify(JSON.parse(output), null, 2)
  } catch {
    const lines = output.split('\n').filter(Boolean)
    if (lines.length < 2 || !lines.every(line => line.startsWith('{'))) return output
    try {
      return lines.map(line => JSON.stringify(JSON.parse(line), null, 2)).join('\n')
    } catch {
      return output
    }
  }
}
