import type {
  ActivityEvent, ChangeInfo, HistoryEntry, MemoryEntry, ProcessDetail, ProcessSummary, ProjectMeta, ReviewEntry,
} from '../bindings'
import type { DemoTask } from './project'

// A fictional marina-management project. Keep names, people and paths invented:
// the documentation screenshots are made from this data.

const HOUR = 3_600_000
const NOW = Date.now()
/** ISO timestamp `hours` before the demo started. */
export const hoursAgo = (hours: number) => new Date(NOW - hours * HOUR).toISOString()
const epochHoursAgo = (hours: number) => Math.floor((NOW - hours * HOUR) / 1000)

export const PROJECT_PATH = '/home/dev/code/harbor'
const project = (project_path: string, name: string, prefix: string, project_id: string): ProjectMeta =>
  ({ project_path, project_id, name, prefix, compatible: true, schema_message: '' })
export const PROJECTS = [
  project(PROJECT_PATH, 'harbor', 'harbor', 'a1b2c3d4e5f60718'),
  project('/home/dev/code/tidepool', 'tidepool', 'tide', 'b1b2c3d4e5f60718'),
]
export const REMOTE_PROJECT = project('ssh://build-box/srv/city/lighthouse', 'lighthouse', 'lh', 'c1b2c3d4e5f60718')

export const CONTEXT_LABELS = ['branch:main', 'repo:harbor', 'worktree:harbor']

// [id, title, status, priority, type, assignee, labels, dependsOn]
type Row = [string, string, string, number, string, string | null, string[], string[]?]
const rows: Row[] = [
  ['harbor-9k2', 'Berth reservations v2', 'in_progress', 1, 'epic', 'maya', ['openspec:add-berth-reservations']],
  ['harbor-9k2.1', 'Add reservation table and migration', 'closed', 1, 'task', 'maya', ['openspec:add-berth-reservations', 'area:database']],
  ['harbor-9k2.2', 'Reject overlapping reservations at write time', 'in_progress', 0, 'task', 'maya', ['openspec:add-berth-reservations', 'area:api'], ['harbor-9k2.1']],
  ['harbor-9k2.3', 'Expose reservation search endpoint', 'open', 1, 'task', null, ['openspec:add-berth-reservations', 'area:api'], ['harbor-9k2.1']],
  ['harbor-9k2.4', 'Reservation calendar view', 'open', 2, 'task', null, ['openspec:add-berth-reservations', 'area:web'], ['harbor-9k2.2', 'harbor-9k2.3']],
  ['harbor-9k2.5', 'Email the skipper when a berth is reassigned', 'blocked', 2, 'task', 'jonas', ['openspec:add-berth-reservations', 'area:notifications'], ['harbor-9k2.2']],
  ['harbor-9k2.6', 'Document the reservation API', 'open', 3, 'chore', null, ['openspec:add-berth-reservations', 'docs'], ['harbor-9k2.3']],
  ['harbor-4fd', 'Tide table import drops the last row of each file', 'open', 0, 'bug', null, ['area:importer', 'human']],
  ['harbor-7qa', 'Login redirect loops when the session cookie is expired', 'in_progress', 0, 'bug', 'priya', ['area:auth']],
  ['harbor-b31', 'Cache vessel lookups by MMSI', 'open', 2, 'feature', 'me', ['area:api']],
  ['harbor-c0e', 'Upgrade to Postgres 18', 'blocked', 2, 'chore', 'jonas', ['area:database', 'openspec:paused', 'openspec:upgrade-postgres']],
  ['harbor-d5x', 'Berth map is unreadable on high-contrast displays', 'open', 1, 'bug', 'me', ['area:web', 'a11y']],
  ['harbor-e8m', 'Export the daily manifest as CSV', 'open', 3, 'feature', null, ['area:web']],
  ['harbor-f2t', 'Rotate the webhook signing key without downtime', 'open', 1, 'task', 'priya', ['area:security', 'openspec:rotate-webhook-keys']],
  ['harbor-g6r', 'Flaky test: arrivals feed reconnects twice', 'open', 2, 'bug', null, ['worker:testgaps', 'area:api']],
  ['harbor-h1w', 'Outdated image decoder has a known vulnerability', 'open', 0, 'bug', null, ['worker:audit', 'area:security']],
  ['harbor-j7n', 'Show wind warnings on the arrivals board', 'open', 2, 'feature', null, ['area:web', 'openspec:wind-warnings'], ['harbor-k4p']],
  ['harbor-k4p', 'Weather provider client with retry and backoff', 'open', 2, 'task', null, ['area:api', 'openspec:wind-warnings']],
  ['harbor-m9s', 'Remove the legacy SOAP endpoint', 'closed', 3, 'chore', 'maya', ['area:api']],
  ['harbor-n3v', 'Decide the retention period for vessel positions before the storage migration starts, because it changes the partition scheme', 'open', 1, 'decision', null, ['human', 'area:database']],
  ['harbor-p5y', 'Paginate the vessel history page', 'closed', 2, 'feature', 'jonas', ['area:web']],
  ['harbor-q8c', 'Backlog: offline mode for harbour staff tablets', 'open', 4, 'feature', null, ['area:web']],
  ['harbor-r2k', 'Typo in the Dutch translation of "berth"', 'open', 4, 'bug', null, ['i18n']],
  ['harbor-s6j', 'Investigate slow startup on cold cache', 'in_progress', 2, 'task', 'me', ['area:performance', 'branch:perf/cold-start']],
]
const DESC: Record<string, string> = {
  'harbor-9k2.2': '## Problem\n\nTwo clerks can reserve the same berth for overlapping times. The check runs in the browser only.\n\n## Approach\n\nAdd an exclusion constraint on `berth_id` and the time range, and map the database error to a `409` in `createReservation`.\n\n- [x] Constraint added in the migration\n- [ ] Handler returns `409` with the conflicting reservation\n- [ ] Regression test for touching ranges\n\n```sql\nALTER TABLE reservation ADD CONSTRAINT no_overlap\n  EXCLUDE USING gist (berth_id WITH =, during WITH &&);\n```\n\n> Touching ranges are allowed: 10:00-12:00 and 12:00-14:00 do not conflict.',
  'harbor-c0e': 'Paused: waiting for the extension vendor to publish a Postgres 18 build',
  'harbor-4fd': 'The importer stops one row early when the file has no trailing newline.',
  'harbor-n3v': 'Options: 30 days, 90 days, or 13 months. Longer retention needs monthly partitions.',
}

export function seedTasks(): DemoTask[] {
  return rows.map(([id, title, status, priority, task_type, assignee, labels, dependencies = []], i) => ({
    id, title, status, priority, task_type, assignee, labels, dependencies: [...dependencies], dependents: [],
    description: DESC[id] ?? null,
    created_at: hoursAgo(24 * 20 + i * 5),
    updated_at: hoursAgo(i * 3 + 1),
    worker: labels.find(label => label.startsWith('worker:'))?.slice('worker:'.length) ?? null,
  }))
}

/** Extra issue for large-scale scenarios, spread over the generated changes if there are any. */
export function generatedTask(i: number, changes: number): DemoTask {
  const topic = ['Tidy logging', 'Extend coverage', 'Review copy', 'Check limits'][i % 4]
  const area = ['api', 'web', 'database'][i % 3]
  return {
    id: `harbor-x${i.toString(36)}`,
    title: `${topic} in the ${area} module, part ${i + 1}`,
    status: ['open', 'open', 'in_progress', 'closed', 'closed'][i % 5],
    priority: i % 5,
    task_type: 'task',
    assignee: null,
    labels: [`area:${area}`, ...(changes > 0 ? [`openspec:${generatedChange(i % changes).slug}`] : [])],
    dependencies: [],
    dependents: [],
    description: null,
    created_at: hoursAgo(600 + i),
    updated_at: hoursAgo(1 + i),
    worker: null,
  }
}

const change = (name: string, hours: number, specs: string[], extra: Partial<ChangeInfo> = {}): ChangeInfo => ({
  name, slug: name, is_archived: false, has_proposal: true, has_design: true, has_tasks: true,
  last_modified: String(epochHoursAgo(hours)), specs, ...extra,
})
export const CHANGES: ChangeInfo[] = [
  change('add-berth-reservations', 2, ['berth-reservations', 'notifications']),
  change('rotate-webhook-keys', 20, ['webhooks']),
  change('upgrade-postgres', 70, ['data-layer'], { has_design: false }),
  change('wind-warnings', 95, ['arrivals-board']),
  change('offline-tablets', 200, [], { has_design: false, has_tasks: false }),
  change('2026-10-02-vessel-history-pages', 1900, ['vessel-history'], { slug: 'vessel-history-pages', is_archived: true }),
  change('2026-09-11-remove-soap-endpoint', 2400, ['public-api'], { slug: 'remove-soap-endpoint', is_archived: true }),
]
export const generatedChange = (i: number) => change(`module-cleanup-${i + 1}`, 210 + i, [`module-${(i % 12) + 1}`])

/** Checked and total boxes in tasks.md, by change slug. */
export const PROGRESS: Record<string, [done: number, total: number]> = {
  'add-berth-reservations': [4, 11],
  'rotate-webhook-keys': [0, 6],
  'upgrade-postgres': [3, 5],
  'wind-warnings': [7, 7],
  'vessel-history-pages': [9, 9],
  'remove-soap-endpoint': [4, 4],
}

/** Artifact text by file name. `spec` stands in for every specs/<name>/spec.md. */
export const DOCS: Record<string, string> = {
  'proposal.md': '## Why\n\nClerks reserve berths by phone and record them in a spreadsheet. Double bookings happen about twice a week in summer.\n\n## What changes\n\n- Reservations are stored per berth and time range\n- Overlapping reservations are rejected by the server\n- Skippers get an email when their berth changes\n\n## Impact\n\n| Area | Change |\n|---|---|\n| `api/reservations` | New endpoints |\n| `web/calendar` | New view |\n',
  'design.md': '## Context\n\nThe berth table has no notion of time.\n\n## Decisions\n\n### Use an exclusion constraint\n\nThe database is the only place that sees every write.\n',
  'tasks.md': '## 1. Storage\n\n- [x] 1.1 Add reservation table and migration\n- [ ] 1.2 Reject overlapping reservations at write time\n\n## 2. API\n\n- [ ] 2.1 Expose reservation search endpoint\n',
  spec: '## ADDED Requirements\n\n### Requirement: Reject overlapping reservations\n\nThe system SHALL reject a reservation that overlaps another reservation for the same berth.\n\n#### Scenario: Overlap\n\n- **WHEN** a clerk reserves berth 4 from 10:00 to 12:00 and it is already reserved from 11:00\n- **THEN** the request fails and names the existing reservation\n',
}

const historyEntry = (id: string, hours: number, actor: string, entry: Partial<HistoryEntry>): HistoryEntry => ({
  id, field: 'status', old_value: null, new_value: null, actor, timestamp: hoursAgo(hours), entry_type: 'field_change', body: null, ...entry,
})
const commentEntry = (id: string, hours: number, actor: string, body: string) =>
  historyEntry(id, hours, actor, { field: 'comment', entry_type: 'comment', body })
export const HISTORY = (id: string): HistoryEntry[] => [
  historyEntry(`${id}-h1`, 400, 'maya', { new_value: 'open' }),
  historyEntry(`${id}-h2`, 90, 'jonas', { field: 'priority', old_value: '2', new_value: '0' }),
  commentEntry(`${id}-c1`, 60, 'priya', 'I reproduced this with two browsers. The second request returns 200.'),
  historyEntry(`${id}-h3`, 26, 'maya', { old_value: 'open', new_value: 'in_progress' }),
  commentEntry(`${id}-c2`, 5, 'maya', 'Constraint is in. Next: map the error to a 409.'),
]

// [source, kind, summary]
const EVENT_KINDS = [
  ['bd', 'issue.updated', 'harbor-9k2.2 status changed to in_progress'],
  ['hook', 'post-commit', 'Commit 4c1f0aa mentions harbor-9k2.2'],
  ['bd', 'comment.added', 'maya commented on harbor-9k2.2'],
  ['gitnexus', 'analyze.finished', 'Indexed 1,204 symbols'],
  ['beads', 'issue.created', 'harbor-h1w Outdated image decoder has a known vulnerability'],
]
export const EVENTS: ActivityEvent[] = Array.from({ length: 34 }, (_, i) => {
  const [source, kind, summary] = EVENT_KINDS[i % EVENT_KINDS.length]
  return {
    id: `ev-${i}`, ts: hoursAgo((34 - i) * 0.17), source, kind, summary,
    detail: JSON.stringify({ issue: 'harbor-9k2.2', actor: 'maya' }), correlation_id: null,
  }
})

const formula = (name: string, type: string, steps: number, vars: number, description: string, folder = PROJECT_PATH) =>
  ({ name, type, description, source: `${folder}/.beads/formulas/${name}.formula.toml`, steps, vars })
/** Printed by `bd formula list --json`. */
export const FORMULAS = [
  formula('berth-inspection', 'workflow', 5, 1, 'Inspect a berth, file defects and plan the repairs'),
  formula('incident-review', 'workflow', 3, 0, 'Timeline, causes and follow-up issues'),
  formula('release-checklist', 'workflow', 4, 1, 'Tag, build, publish and announce a release'),
  formula('review-steps', 'expansion', 0, 0, 'Adds a review and a fix step after a step'),
  formula('season-opening', 'convoy', 6, 2, 'Prepare every pier for the start of the season'),
  formula('security-gate', 'aspect', 0, 0, 'Asks for a security check before every publish step', '/home/dev'),
  formula('weekly-triage', 'workflow', 1, 2, 'Sort, label and assign the new issues of a week', '/home/dev'),
]

export const PROCESSES: ProcessSummary[] = [
  { name: 'CreateReservation → InsertReservation', cluster: 'Reservations', step_count: 7 },
  { name: 'CancelReservation → SendEmail', cluster: 'Reservations', step_count: 5 },
  { name: 'ImportTides → ParseRow', cluster: 'Importer', step_count: 6 },
  { name: 'Login → RefreshSession', cluster: 'Auth', step_count: 4 },
  { name: 'ArrivalsFeed → Reconnect', cluster: 'Realtime', step_count: 5 },
  { name: 'VerifyWebhook → LoadKey', cluster: 'Security', step_count: 3 },
]
// [symbol, file]
const STEPS = [
  ['createReservation', 'reservations'], ['validateRange', 'validate'], ['withTransaction', 'db'],
  ['insertReservation', 'db'], ['mapConstraintError', 'errors'], ['publishEvent', 'events'], ['sendResponse', 'http'],
]
export const processDetail = ({ name, cluster, step_count }: ProcessSummary): ProcessDetail => ({
  name,
  cluster,
  steps: STEPS.slice(0, step_count).map(([symbol, file], i) => ({
    symbol, file: `src/api/${file}.ts`, line: 12 + i * 31, snippet: `export async function ${symbol}(input: ReservationInput) {`,
  })),
})

export const MEMORY: MemoryEntry[] = Array.from({ length: 14 }, (_, i) => {
  const issue = ['harbor-9k2.2', 'harbor-7qa', 'harbor-4fd'][i % 3]
  const ts = epochHoursAgo(i * 1.4)
  const preview = 'Used an exclusion constraint instead of a check in the handler because two workers can race.'
  return {
    key: `branch:main|worktree:harbor|repo:harbor|issue:${issue}|type:${['trajectory', 'decision'][i % 2]}|ts:${ts}`,
    score: 0.91 - i * 0.03, namespace: 'default', preview, body: `${preview}\n\nOutcome: tests pass.`, ts,
  }
})

const review = (key: string, hours: number, title: string, branch: string, extra: Pick<ReviewEntry, 'kind' | 'kind_raw'> & Partial<ReviewEntry>): ReviewEntry => ({
  key, title, branch, pr: null, task_id: 'harbor-9k2.2', ts_epoch: epochHoursAgo(hours),
  body: '## Summary\n\nOne finding.\n\n- `mapConstraintError` swallows unknown errors', ...extra,
})
export const REVIEWS: ReviewEntry[] = [
  review('rev-0', 1, 'PR 128: reject overlapping reservations', 'feat/reservations', { kind: 'PrReview', kind_raw: 'pr-review', pr: '128' }),
  review('rev-1', 22, 'Constraint error mapping', 'feat/reservations', { kind: 'CodeReview', kind_raw: 'code-review' }),
  review('rev-2', 45, 'Webhook key handling', 'main', { kind: 'SecurityReview', kind_raw: 'security-review' }),
  review('rev-3', 68, 'Startup cache', 'perf/cold-start', { kind: 'CodeReview', kind_raw: 'code-review' }),
]
