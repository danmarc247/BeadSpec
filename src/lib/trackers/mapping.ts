import type { OutsideIssue, OutsideState, TrackerBead, TrackerReading } from '../../bindings'
import { statusLabel } from '../status'

export type MappingState =
  /** The issue and the bead say the same. */
  | 'same'
  | 'differs'
  /** The bead names an issue, but nothing was read that it could be compared with. */
  | 'not_compared'
  /** The tracker does not have the issue that the bead names. */
  | 'not_found'
  /** The bead names something outside the connected project. */
  | 'elsewhere'
  | 'only_tracker'
  | 'only_project'

export interface Difference {
  field: 'title' | 'state' | 'priority'
  tracker: string
  project: string
}

/** One issue, one bead, or both when they belong together. */
export interface MappingRow {
  id: string
  /** Name of the issue in the tracker, if there is one. */
  key: string | null
  issue: OutsideIssue | null
  bead: TrackerBead | null
  state: MappingState
  differences: Difference[]
  /** Other beads that name the same issue. */
  sharedWith: string[]
  /** Nothing is left to do on either side. */
  finished: boolean
}

const STATE_NAMES: Record<OutsideState, string> = { open: 'Open', in_progress: 'In progress', closed: 'Closed' }

/** Only what both sides record. Other bead statuses, such as blocked, exist in Beads alone. */
export function differencesOf(issue: OutsideIssue, bead: TrackerBead): Difference[] {
  const found: Difference[] = []
  if (issue.title.trim() !== shorten(bead.title)) found.push({ field: 'title', tracker: issue.title, project: bead.title })
  const isClosed = bead.status === 'closed'
  const isStateDifferent = (issue.state === 'closed') !== isClosed
    // GitHub and GitLab do not record that work has started, so "open" says nothing about it.
    || (issue.state === 'in_progress' && bead.status === 'open')
    || (issue.state === 'open' && bead.status === 'in_progress' && issue.state_name.toLowerCase() !== 'open')
  if (isStateDifferent) {
    found.push({ field: 'state', tracker: issue.state_name || STATE_NAMES[issue.state], project: statusLabel(bead.status) })
  }
  if (issue.priority !== null && issue.priority !== bead.priority) {
    found.push({ field: 'priority', tracker: `P${issue.priority}`, project: `P${bead.priority}` })
  }
  return found
}

/** The backend cuts titles at this length, so a longer one in the project is not a difference. */
const MAX_TITLE_CHARS = 500
const shorten = (title: string) => (title.length > MAX_TITLE_CHARS ? [...title].slice(0, MAX_TITLE_CHARS).join('') : title).trim()

/** Pairs issues with beads: linked pairs first, then what is missing on either side. */
export function buildMapping(beads: readonly TrackerBead[], reading: TrackerReading | null): MappingRow[] {
  const issues = new Map(reading?.issues.map(issue => [issue.key, issue]))
  const beadsByKey = new Map<string, string[]>()
  for (const { id, link } of beads) {
    if (link.kind !== 'issue') continue
    const ids = beadsByKey.get(link.key)
    if (ids) ids.push(id)
    else beadsByKey.set(link.key, [id])
  }

  const linked: MappingRow[] = []
  const unlinked: MappingRow[] = []
  const pullRequests = new Set(reading?.pull_requests)
  for (const bead of beads) {
    const row = rowOf(bead, reading, issues, pullRequests)
    row.sharedWith = row.key ? beadsByKey.get(row.key)!.filter(id => id !== bead.id) : []
    if (row.state === 'only_project') unlinked.push(row)
    else linked.push(row)
  }
  const onlyTracker = [...issues.values()].filter(issue => !beadsByKey.has(issue.key)).map((issue): MappingRow => ({
    id: `issue:${issue.key}`, key: issue.key, issue, bead: null, state: 'only_tracker', differences: [], sharedWith: [],
    finished: issue.state === 'closed',
  }))
  return [...linked, ...onlyTracker, ...unlinked]
}

function rowOf(
  bead: TrackerBead, reading: TrackerReading | null, issues: ReadonlyMap<string, OutsideIssue>, pullRequests: ReadonlySet<string>,
): MappingRow {
  const row = { id: `bead:${bead.id}`, bead, issue: null, key: null, differences: [], sharedWith: [], finished: bead.status === 'closed' }
  if (bead.link.kind === 'none') return { ...row, state: 'only_project' }
  if (bead.link.kind === 'elsewhere') return { ...row, state: 'elsewhere' }
  const { key } = bead.link
  const issue = issues.get(key)
  if (!issue && pullRequests.has(key)) return { ...row, key, state: 'elsewhere' }
  // When the tracker has more issues than were read, a missing one may well exist.
  if (!issue) return { ...row, key, state: reading && !reading.capped ? 'not_found' : 'not_compared' }
  const differences = differencesOf(issue, bead)
  return {
    ...row, key, issue, differences,
    state: differences.length > 0 ? 'differs' : 'same',
    finished: row.finished && issue.state === 'closed',
  }
}

export type MappingCounts = Record<MappingState, number> & { linked: number }

/** Counts work that is not finished, because that is what people have to look after. */
export function countOpen(rows: readonly MappingRow[]): MappingCounts {
  const counts: MappingCounts = { same: 0, differs: 0, not_compared: 0, not_found: 0, elsewhere: 0, only_tracker: 0, only_project: 0, linked: 0 }
  for (const row of rows) {
    if (row.finished) continue
    counts[row.state]++
    if (row.state === 'same' || row.state === 'differs' || row.state === 'not_compared') counts.linked++
  }
  return counts
}

export function stateText(state: MappingState, tracker: string): string {
  switch (state) {
    case 'same': return 'Same on both sides'
    case 'differs': return 'Different'
    case 'not_compared': return 'Linked, not compared'
    case 'not_found': return `Not found in ${tracker}`
    case 'elsewhere': return 'Linked to another place'
    case 'only_tracker': return `Only in ${tracker}`
    case 'only_project': return 'Only in this project'
  }
}
