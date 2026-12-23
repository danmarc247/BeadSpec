import type {
  ActivityEvent, HistoryEntry, MemoryEntry, ProjectMeta, ReviewEntry,
} from '../bindings'

// Data that exists only in the demo: other projects, GitNexus, Ruflo and activity. The
// issues and OpenSpec files are in test-data/harbor. Keep names, people and paths
// invented: the documentation screenshots are made from this data.

const HOUR = 3_600_000
export const NOW = Date.now()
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
export const WSL_PROJECT = project('\\\\wsl.localhost\\Ubuntu\\home\\dev\\code\\breakwater', 'breakwater', 'bw', 'd1b2c3d4e5f60718')

const historyEntry = (id: string, hours: number, actor: string, entry: Partial<HistoryEntry>): HistoryEntry => ({
  id, field: 'status', old_value: null, new_value: null, actor, timestamp: hoursAgo(hours), entry_type: 'field_change', body: null, ...entry,
})
/** Field changes shown for every issue. Comments come from the sample project. */
export const historyOf = (id: string): HistoryEntry[] => [
  historyEntry(`${id}-h1`, 400, 'maya', { new_value: 'open' }),
  historyEntry(`${id}-h2`, 90, 'jonas', { field: 'priority', old_value: '2', new_value: '0' }),
  historyEntry(`${id}-h3`, 26, 'maya', { old_value: 'open', new_value: 'in_progress' }),
]

// [source, kind, summary]
const EVENT_KINDS = [
  ['bd', 'issue.updated', 'harbor-9k2.2 status changed to in_progress'],
  ['hook', 'post-commit', 'Commit 4c1f0aa mentions harbor-9k2.2'],
  ['bd', 'comment.added', 'maya commented on harbor-9k2.2'],
  ['gitnexus', 'gitnexus.index_refreshed', 'GitNexus index refreshed'],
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

/** Notes of the project. Every third one has the older kind of key. */
export const MEMORY: Array<MemoryEntry & { text: string }> = Array.from({ length: 14 }, (_, i) => {
  const issue = ['harbor-9k2.2', 'harbor-7qa', 'harbor-4fd'][i % 3]
  const ts = epochHoursAgo(i * 1.4)
  const parts = ['branch:main', 'worktree:harbor', 'repo:harbor', `issue:${issue}`, `type:${['trajectory', 'decision'][i % 2]}`, `ts:${ts}`]
  return {
    key: parts.join(i % 3 === 2 ? '|' : ','), namespace: 'default', updated_at: ts * 1000,
    text: 'Used an exclusion constraint instead of a check in the handler because two workers can race.\n\nOutcome: tests pass.',
  }
})

/** What an older version of the app left in the home folder. */
export const HOME_MEMORY: typeof MEMORY = [1, 2].map(i => ({
  key: `branch:main|worktree:harbor|repo:harbor|openspec:add-berth-reservations|type:validate-history|outcome:pass|ts:${epochHoursAgo(500 * i) * 1000}`,
  namespace: 'default', updated_at: epochHoursAgo(500 * i) * 1000,
  text: '{"change_slug":"add-berth-reservations","valid":true,"errors":[]}',
}))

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

/** Somebody answered the demo user, so "Needs you" has a new reply. */
const spoken = (n: number, actor: string, hours: number, body: string): HistoryEntry => ({
  id: `harbor-d5x-c${n}`, field: 'comment', old_value: null, new_value: null, actor, timestamp: hoursAgo(hours), entry_type: 'comment', body,
})
export const REPLIED = {
  id: 'harbor-d5x',
  comments: [
    spoken(1, 'me', 26, 'Does this also happen with the screen reader on the tablets?'),
    spoken(2, 'priya', 3, 'Yes, on both tablets. The message is read out only after a reload. Shall I fix it in the same change?'),
  ],
}
