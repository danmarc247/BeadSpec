import type { IssueChange } from '../../bindings'
import { isDay } from '../dueDate'
import { dayAfter, dueChoices, putOffChoices, willChange, type IssueInfo } from '../issueChanges'
import { formatDay, formatUntil } from '../format/date'
import { isPlanLabel, planLabel, planOf, planTitle } from '../planLabels'
import { PRIORITIES, priorityLabel } from '../priority'
import { isGitContextLabel } from '../../stores/moduleSettings'
import { CORE_STATUSES, statusLabel } from '../status'
import type { Action, ActionContext, ActionOption, ChoiceAction, SimpleAction } from './types'

const one = ({ issues }: ActionContext) => issues.length === 1
const some = ({ issues }: ActionContext) => issues.length > 0
const allClosed = ({ issues }: ActionContext) => issues.every(issue => issue.status === 'closed')
const whileOpen = (context: ActionContext) => (allClosed(context) ? 'Already closed. Reopen it first.' : null)

function option({ issues }: ActionContext, id: string, label: string, change: IssueChange): ActionOption {
  return { id, label, change, current: issues.every(issue => !willChange(issue, change)) }
}

const closing: IssueChange = { kind: 'close', reason: null, force: false }

/** Closing is a command of its own in Beads: it looks at blockers and child issues first. */
export const statusChange = (status: string): IssueChange => (status === 'closed' ? closing : { kind: 'status', status })

/** The label that asks a person to decide something; see `bd human`. */
export const HUMAN_LABEL = 'human'

const setStatus: ChoiceAction = {
  id: 'issue.status', group: 'issue', label: 'Set status', icon: 'CircleDot', shortcut: 'quickStatus', level: 'A', undo: 'real',
  keywords: 'state start block close reopen',
  applies: some,
  options: context => CORE_STATUSES.map(status => option(context, status, statusLabel(status), statusChange(status))),
}

const setPriority: ChoiceAction = {
  id: 'issue.priority', group: 'issue', label: 'Set priority', icon: 'SignalHigh', shortcut: 'setPriority', level: 'A', undo: 'real',
  keywords: 'urgent important p0 p1 p2 p3 p4',
  applies: some,
  options: context => PRIORITIES.map(({ value }) => option(context, `P${value}`, priorityLabel(value), { kind: 'priority', priority: value })),
}

const assign: ChoiceAction = {
  id: 'issue.assign', group: 'issue', label: 'Assign', icon: 'User', shortcut: 'assign', level: 'A', undo: 'real',
  keywords: 'assignee owner person who responsible',
  applies: some,
  options: context => {
    const { actor, issues } = context
    const others = context.known().assignees.filter(name => name !== actor)
    return [
      ...(actor ? [option(context, `to:${actor}`, `${actor} (you)`, { kind: 'assignee', assignee: actor })] : []),
      ...(issues.some(issue => issue.assignee) ? [option(context, 'nobody', 'Nobody', { kind: 'assignee', assignee: null })] : []),
      ...others.map(name => option(context, `to:${name}`, name, { kind: 'assignee', assignee: name })),
    ]
  },
  typed: {
    placeholder: 'Name of the person or agent',
    parse: (text, context) => {
      const name = text.trim()
      return name ? option(context, `to:${name}`, `Assign to ${name}`, { kind: 'assignee', assignee: name }) : 'Enter a name'
    },
  },
}

const addLabel: ChoiceAction = {
  id: 'issue.addLabel', group: 'issue', label: 'Add a label', icon: 'Tag', shortcut: 'addLabel', level: 'A', undo: 'real',
  keywords: 'tag',
  applies: some,
  options: context => context.known().labels.map(label => option(context, `label:${label}`, label, { kind: 'add_label', label })),
  typed: {
    placeholder: 'Label',
    parse: (text, context) => {
      const label = text.trim()
      return label ? option(context, `label:${label}`, `Add label ${label}`, { kind: 'add_label', label }) : 'Enter a label'
    },
  },
}

/** Labels of the issues, without those that only mean something with the Git views on. */
const shownLabels = ({ issues, modules }: ActionContext) =>
  [...new Set(issues.flatMap(issue => issue.labels))]
    .filter(label => modules.git || !isGitContextLabel(label))
    .sort((a, b) => a.localeCompare(b))

const removeLabel: ChoiceAction = {
  id: 'issue.removeLabel', group: 'issue', label: 'Remove a label', icon: 'Tags', level: 'A', undo: 'real',
  keywords: 'tag untag',
  applies: some,
  unavailable: context => (shownLabels(context).length > 0 ? null : 'There are no labels to remove.'),
  options: context => shownLabels(context)
    .map(label => option(context, `label:${label}`, label, { kind: 'remove_label', label })),
}

const PLAN = /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u

const plan: ChoiceAction = {
  id: 'issue.plan', group: 'issue', label: 'Move to a plan', icon: 'FileText', module: 'openspec', level: 'A', undo: 'real',
  keywords: 'openspec change label group',
  applies: some,
  options: context => [
    ...(context.issues.some(planOf) ? [option(context, 'none', 'No plan', { kind: 'plan', plan: null })] : []),
    ...context.known().labels.filter(isPlanLabel).map(label => planOf({ labels: [label] })!)
      .map(slug => option(context, `plan:${slug}`, planTitle(slug), { kind: 'plan', plan: slug })),
  ],
  typed: {
    placeholder: 'Name of the plan, as add-sign-in',
    parse: (text, context) => {
      const slug = text.trim()
      return PLAN.test(slug) && isPlanLabel(planLabel(slug)) ? option(context, `plan:${slug}`, `Move to ${planTitle(slug)}`, { kind: 'plan', plan: slug }) : 'Enter the name of a plan, without spaces'
    },
  },
}

const dueOn = (context: ActionContext, day: string | null, label: string) =>
  option(context, day ?? 'none', label, { kind: 'edit', field: 'due', value: day })

const setDue: ChoiceAction = {
  id: 'issue.due', group: 'issue', label: 'Set a due date', icon: 'CalendarClock', level: 'A', undo: 'real',
  keywords: 'deadline date due overdue',
  applies: some,
  unavailable: whileOpen,
  options: context => [
    ...dueChoices(context.today).map(({ name, until }) => dueOn(context, until, `${name}, ${formatUntil(until)}`)),
    ...(context.issues.some(issue => issue.due_at) ? [dueOn(context, null, 'No due date')] : []),
  ],
  typed: {
    placeholder: 'Another date, as 2027-01-31',
    parse: (text, context) => {
      const day = text.trim()
      return isDay(day) ? dueOn(context, day, `Due ${formatDay(day)}`) : 'Enter a date as year-month-day'
    },
  },
}

const putOff: ChoiceAction = {
  id: 'issue.putOff', group: 'issue', label: { manager: 'Put off until', developer: 'Defer until' }, icon: 'Pause', level: 'A', undo: 'real',
  keywords: 'defer snooze later postpone date put off',
  applies: some,
  unavailable: whileOpen,
  options: ({ today }) => putOffChoices(today).map(({ name, until }) =>
    ({ id: name, label: `${name}, ${formatUntil(until)}`, change: { kind: 'put_off', until } })),
  typed: {
    placeholder: 'Another date, as 2027-01-31',
    parse: (text, { today }) => {
      const until = text.trim()
      if (!isDay(until)) return 'Enter a date as year-month-day'
      if (until <= dayAfter(today, 0)) return 'Choose a day after today'
      return { id: until, label: `Until ${formatDay(until)}`, change: { kind: 'put_off', until } }
    },
  },
}

const close: SimpleAction = {
  id: 'issue.close', group: 'issue', label: 'Close with a reason…', icon: 'CircleCheck', level: 'B', undo: 'real',
  keywords: 'done finish complete resolve',
  applies: some,
  unavailable: context => (allClosed(context) ? 'Already closed.' : null),
  run: ({ issues, services }) => services.review(issues, closing),
}

const claim: SimpleAction = {
  id: 'issue.claim', group: 'issue', label: { manager: 'Take it myself', developer: 'Claim' }, icon: 'Hand', level: 'A',
  undo: { none: 'Set the status and the assignee back yourself.' },
  keywords: 'start work take',
  applies: context => one(context) && context.issues[0].status === 'open',
  unavailable: ({ issues: [issue] }) => (issue.assignee ? `${issue.assignee} already has it.` : null),
  run: ({ issues: [issue], services }) => services.claim(issue),
}

const sendToCity: SimpleAction = {
  id: 'issue.sendToCity', group: 'issue', label: 'Send to Gas City…', icon: 'Building2', level: 'C', module: 'gascity',
  undo: { none: 'An agent may have started on it already.' },
  keywords: 'sling agent hand over dispatch convoy ai worker',
  applies: some,
  unavailable: context => (allClosed(context) ? 'Already closed.' : null),
  run: ({ issues, services }) => services.sendToCity(issues),
}

const createConvoy: SimpleAction = {
  id: 'issue.createConvoy', group: 'issue', label: 'Create convoy…', icon: 'Truck', level: 'C', module: 'gascity',
  undo: { none: 'The convoy can be closed in the Convoys tab.' },
  keywords: 'gas city group follow target branch owner',
  applies: some,
  run: ({ issues, services }) => services.createConvoy(issues),
}

const flag: SimpleAction = {
  id: 'issue.flag', group: 'issue', label: 'Ask a person to decide', icon: 'CircleHelp', level: 'A', undo: 'real',
  keywords: 'human decision flag question needs you',
  applies: some,
  unavailable: ({ issues }) => (issues.every(issue => issue.labels.includes(HUMAN_LABEL)) ? 'Already marked as a decision for a person.' : null),
  run: ({ issues, services }) => services.apply(issues, { kind: 'add_label', label: HUMAN_LABEL }),
}

const read = (id: string, label: string, icon: SimpleAction['icon'], run: SimpleAction['run'], more: Partial<SimpleAction> = {}): SimpleAction =>
  ({ id: `issue.${id}`, group: 'issue', label, icon, level: 'A', undo: 'nothing', applies: one, run, ...more })

const link = (issue: IssueInfo) => `[${issue.id}: ${issue.title}]`

export const ISSUE_ACTIONS: readonly Action[] = [
  read('open', 'Open in its own tab', 'PanelRightOpen', ({ issues: [issue], services }) => services.openIssue(issue.id, { pin: true }), { shortcut: 'pinFocused' }),
  setStatus,
  setPriority,
  assign,
  claim,
  addLabel,
  removeLabel,
  plan,
  setDue,
  putOff,
  close,
  flag,
  sendToCity,
  createConvoy,
  read('edit', 'Edit the description', 'Pencil', ({ issues: [issue], services }) => services.editDescription(issue), {
    shortcut: 'editDescription', undo: { none: 'The editor asks before it overwrites a newer version.' },
  }),
  read('comment', 'Write a comment', 'MessageSquare', ({ issues: [issue], services }) => services.writeComment(issue), {
    shortcut: 'writeComment', undo: { none: 'A comment cannot be changed or deleted after sending.' },
  }),
  read('newChild', 'New child issue', 'ListPlus', ({ issues: [issue], services }) => services.newIssue(issue), { keywords: 'create add subtask parent' }),
  read('select', 'Select or deselect', 'SquareCheck', ({ issues, services }) => services.toggleSelected(issues.map(({ id }) => id)), {
    shortcut: 'toggleSelected', applies: context => one(context) && !context.fromSelection,
  }),
  read('copyId', 'Copy the issue ID', 'Copy', ({ issues, services }) =>
    services.copy(issues.map(({ id }) => id).join('\n'), issues.length === 1 ? issues[0].id : `${issues.length} issue IDs`), { applies: some }),
  read('copyLink', 'Copy as a link with title', 'Link', ({ issues, services }) => services.copy(issues.map(link).join('\n'), 'the link'), { applies: some }),
]
