import type { ChangeInfo } from '../bindings'
import { hoursAgo } from './data'
import type { DemoTask } from './project'

/** Finished changes and old issues, for the clean-up. They are only there with `leftovers=on`. */

const DAY = 24
const requirement = (operation: string, name: string, rule: string, scenario = true) => `## ${operation} Requirements

### Requirement: ${name}

${rule}
${scenario ? `
#### Scenario: On the pier

- **WHEN** a skipper reads the board on the pier
- **THEN** the text can be read without glasses
` : ''}`

interface Leftover { name: string; days: number; files: Record<string, string> }

const CHANGES: Leftover[] = [
  {
    name: 'larger-board-text',
    days: 34,
    files: {
      'proposal.md': '## Why\n\nThe arrivals board is hard to read from the end of the pier.\n',
      'tasks.md': '## 1. Text\n\n- [x] 1.1 Choose a text size\n- [x] 1.2 Shorten the vessel names\n',
      'specs/arrivals-board/spec.md': requirement('MODIFIED', 'Today\'s arrivals', 'The board SHALL list the arrivals of the day in the order of their arrival time, in large text.'),
    },
  },
  {
    name: 'night-mode-board',
    days: 51,
    files: {
      'proposal.md': '## Why\n\nThe board is too bright at night.\n',
      'tasks.md': '## 1. Colours\n\n- [x] 1.1 Switch to dark colours after sunset\n',
      'specs/arrivals-board/spec.md': requirement('ADDED', 'Night colours', 'The board SHALL use dark colours between sunset and sunrise.', false),
    },
  },
]

export const LEFTOVER_FILES = CHANGES.map(({ name, days, files }) => ({
  files,
  info: {
    name, slug: name, is_archived: false, has_proposal: true, has_design: false, has_tasks: true, task_files: ['tasks.md'], specs: ['arrivals-board'],
    last_modified: String(Math.floor(Date.parse(hoursAgo(days * DAY)) / 1000)),
  } satisfies ChangeInfo,
}))

const task = (id: string, title: string, values: Partial<DemoTask>): DemoTask => ({
  id, title, status: 'closed', priority: 2, task_type: 'task', assignee: 'maya', description: null, design: null, acceptance_criteria: null, notes: null,
  due_at: null, defer_until: null, estimated_minutes: null, external_ref: null, links: [], labels: ['openspec:larger-board-text'],
  dependencies: [], dependents: [], parent: null, worker: null, run: null, created_at: hoursAgo(60 * DAY), updated_at: hoursAgo(34 * DAY), ...values,
})

export const LEFTOVER_ISSUES: DemoTask[] = [
  task('harbor-lb4', 'OpenSpec: larger-board-text', { task_type: 'epic', status: 'open' }),
  task('harbor-lb4.1', '1.1 Choose a text size', { parent: 'harbor-lb4' }),
  task('harbor-lb4.2', '1.2 Shorten the vessel names', { parent: 'harbor-lb4' }),
  task('harbor-vh3', 'Show the flag of the vessel in its history', { status: 'open', assignee: null, labels: ['openspec:vessel-history-pages'] }),
  task('harbor-qc6', 'Mount the cameras on the north quay', { status: 'open', labels: ['openspec:quay-cameras'], updated_at: hoursAgo(75 * DAY) }),
  task('harbor-ps2', 'Print the pilot schedule', { status: 'in_progress', labels: [], updated_at: hoursAgo(43 * DAY) }),
  task('harbor-hm8', 'Add the harbour master’s phone number to the footer', { status: 'open', assignee: null, labels: [], updated_at: hoursAgo(140 * DAY) }),
]
