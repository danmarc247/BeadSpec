import type { CityFormulaSelection, DispatchIssue, DispatchTarget, DispatchTargets, LeftOutReason, SendResult } from '../../../bindings'
import { gcCommand } from '../shared/commands'

export const LEFT_OUT: Record<LeftOutReason, string> = {
  missing: 'It no longer exists.',
  closed: 'Closed already.',
  group: 'A group. The issues inside it are listed instead.',
  taken: 'Taken already.',
  question: 'Waits for an answer from you.',
  blocked: 'Marked as blocked.',
  put_off: 'Put off until later.',
  held: 'Has a label that keeps agents away.',
  system: 'A record of Beads or Gas City, not a task.',
}

export function leftOutText({ reason, assignee }: Pick<DispatchIssue, 'reason' | 'assignee'>): string {
  if (reason === 'taken' && assignee) return `${assignee} has it already.`
  return reason ? LEFT_OUT[reason] : ''
}

const MAX_NAMES = 3

/** What an issue waits for, and whether that is part of the same delivery. */
export function waitsText(issue: DispatchIssue, chosen: ReadonlySet<string>): string {
  const names = issue.waits_for.map(({ id }) => id)
  const shown = names.slice(0, MAX_NAMES).join(', ')
  const more = names.length > MAX_NAMES ? ` and ${names.length - MAX_NAMES} more` : ''
  const outside = names.filter(id => !chosen.has(id))
  const note = outside.length === 0 ? '' : outside.length === names.length ? ', not sent now' : `; not sent now: ${outside.slice(0, MAX_NAMES).join(', ')}`
  return `Starts after ${shown}${more}${note}`
}

/** What is chosen at first: everything an agent can take, without what the city has already. */
export const chosenAtFirst = (issues: readonly DispatchIssue[]) =>
  new Set(issues.filter(issue => issue.state !== 'left_out' && !issue.sent_to).map(issue => issue.id))

export function capacityText({ max, running, busy }: DispatchTarget): string {
  const size = max === 1 ? 'One agent' : max === null ? 'Several agents' : `Up to ${max} agents at a time`
  if (busy > 0) return `${size}, ${busy} busy now`
  return running > 0 ? `${size}, ${running} idle now` : `${size}, none running now`
}

/** Everything that keeps an agent from starting. Gas City accepts the work all the same. */
export function pausedText(targets: DispatchTargets, target: DispatchTarget | undefined): string | null {
  const paused = [
    targets.city_suspended && `the city ${targets.info.city_name}`,
    targets.rig_suspended && `the rig ${targets.rig}`,
    target?.suspended && target.name,
  ].filter(name => typeof name === 'string')
  if (paused.length === 0) return null
  const names = paused.join(' and ')
  return `${names[0].toUpperCase()}${names.slice(1)} ${paused.length === 1 ? 'is' : 'are'} paused. The issues are kept, and work starts after you resume ${paused.length === 1 ? 'it' : 'them'}.`
}

export function costText({ provider }: DispatchTarget): string {
  return `The agents work with your ${provider ?? 'own'} account. Every issue uses your quota there and can cost money.`
}

export function permissionText({ permission_mode: mode, effort, unrestricted }: DispatchTarget): string {
  if (!mode) return 'Gas City does not say whether this agent asks before it changes files or runs commands.'
  const settings = `Permission mode: ${mode}${effort ? `, effort: ${effort}` : ''}.`
  return unrestricted ? `${settings} It changes files and runs commands without asking.` : settings
}

/** The same in a terminal. */
export function dispatchCommands(city: string, target: string, title: string, issues: readonly string[], formula?: CityFormulaSelection | null, convoy?: string): string[] {
  const attachment = formula
    ? ['--on', formula.name, ...Object.entries(formula.vars).flatMap(([key, value]) => ['--var', `${key}=${value}`])]
    : []
  return [
    ...(convoy ? [] : [gcCommand(city, 'convoy', 'create', title, ...issues)]),
    ...issues.map(id => gcCommand(city, 'sling', target, id, '--no-convoy', ...attachment)),
  ]
}

export function resultText({ outcome, reason, message }: SendResult): string {
  switch (outcome) {
    case 'sent': return 'Sent'
    case 'left_out': return reason ? LEFT_OUT[reason] : 'Changed in the meantime.'
    case 'refused': return message ?? 'Gas City refused it.'
    case 'unsure': return message ?? 'No answer. It may have arrived.'
  }
}

export const countIssues = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'issue' : 'issues'}`
