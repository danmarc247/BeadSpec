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

/**
 * Says what is missing, or null. The backend checks everything again.
 * `needed` names fields the program would ask for in a terminal.
 */
export function missing(command: CliCommand, draft: CliDraft, needed: readonly string[] = []): string | null {
  const empty = [
    ...command.args.filter(arg => (arg.required || needed.includes(arg.name)) && values(arg, draft.args[arg.name] ?? '').length === 0),
    ...command.flags.filter(flag => needed.includes(flag.name) && values(flag, draft.flags[flag.name] ?? '').length === 0),
  ]
  return empty.length ? `Enter ${empty.map(({ name }) => `“${labelOf(name)}”`).join(' and ')} first.` : null
}

/** Whether the command, with these options, needs a terminal. */
export function opensTerminal(command: CliCommand, draft: CliDraft): boolean {
  const inUse = command.flags.filter(flag => draft.flags[flag.name] && draft.flags[flag.name] !== 'false')
  return inUse.some(flag => flag.mode === 'terminal') || (command.mode === 'terminal' && !inUse.some(flag => flag.mode === 'run'))
}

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
