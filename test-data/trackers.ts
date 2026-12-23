// Reads the issue tracker data in test-data/harbor/trackers.json. Shared by the browser demo
// (Vite) and scripts/ (Node), so it only works on values: no file access.
import { shiftTime, type SeedIssue, type SeedProject } from './seed.ts'

export const TRACKER_IDS = ['linear', 'jira', 'github', 'gitlab'] as const
export type TrackerId = (typeof TRACKER_IDS)[number]

export interface TrackerPerson { name: string; email: string }

export interface TrackerPullRequest {
  number: number
  title: string
  state: 'open' | 'merged'
  branch: string
}

/** One issue as people see it in the tracker. The mock servers turn it into the format of each API. */
export interface TrackerIssue {
  number: number
  title: string
  description: string
  type: string
  /** Name of a state in `Tracker.states`. */
  state: string
  /** Priority on the scale of Beads: 0 is the most urgent, 4 the least. */
  priority: number
  labels: string[]
  /** Key in `TrackerData.people`. */
  assignee: string | null
  createdAt: string
  updatedAt: string
  closedAt?: string
  /** The bead in issues.jsonl that belongs to this issue. */
  bead: string | null
  /** The OpenSpec change of that bead. */
  change: string | null
  pullRequest?: TrackerPullRequest
  comments?: Array<{ author: string; text: string; createdAt: string }>
}

export interface Tracker {
  name: string
  /** Web address of the project in the tracker. */
  web: string
  project: { id: string; key: string; name: string }
  /** When Harbor was last synced with this tracker. */
  lastSync: string
  /** The states of the tracker and the bead status each one stands for. */
  states: Array<{ name: string; status: string }>
  /** Labels that exist in the tracker. */
  labels: string[]
  issues: TrackerIssue[]
}

export interface TrackerData {
  people: Record<string, TrackerPerson>
  trackers: Record<TrackerId, Tracker>
}

/** What JSON.parse or an import of trackers.json returns: pull request states are plain text there. */
export type TrackerJson = {
  people: Record<string, TrackerPerson>
  trackers: Record<TrackerId, Omit<Tracker, 'issues'> & { issues: Array<Omit<TrackerIssue, 'pullRequest'> & { pullRequest?: Omit<TrackerPullRequest, 'state'> & { state: string } }> }>
}

/** The content of trackers.json with its times moved so that the reference time of the project becomes `now`. */
export function loadTrackers({ people, trackers }: TrackerJson, project: SeedProject, now: number): TrackerData {
  const shift = (time: string) => shiftTime(time, project, now)
  const load = (id: TrackerId): Tracker => {
    const { issues, ...tracker } = trackers[id]
    return {
      ...tracker,
      lastSync: shift(tracker.lastSync),
      issues: issues.map(({ closedAt, pullRequest, comments, ...issue }) => ({
        ...issue,
        createdAt: shift(issue.createdAt),
        updatedAt: shift(issue.updatedAt),
        ...(closedAt && { closedAt: shift(closedAt) }),
        ...(pullRequest && { pullRequest: { ...pullRequest, state: pullRequest.state === 'merged' ? 'merged' : 'open' } }),
        ...(comments && { comments: comments.map(comment => ({ ...comment, createdAt: shift(comment.createdAt) })) }),
      })),
    }
  }
  return { people, trackers: { linear: load('linear'), jira: load('jira'), github: load('github'), gitlab: load('gitlab') } }
}

/** What people call an issue: HAR-42 in Linear and Jira, #112 in GitHub and GitLab. */
export const issueKey = (id: TrackerId, { project }: Pick<Tracker, 'project'>, { number }: Pick<TrackerIssue, 'number'>) =>
  id === 'linear' || id === 'jira' ? `${project.key}-${number}` : `#${number}`

/** Path of an issue below the web address of its project. */
export function issuePath(id: TrackerId, tracker: Pick<Tracker, 'project'>, issue: Pick<TrackerIssue, 'number'>): string {
  switch (id) {
    case 'linear': return `/issue/${issueKey(id, tracker, issue)}`
    case 'jira': return `/browse/${issueKey(id, tracker, issue)}`
    case 'github': return `/issues/${issue.number}`
    case 'gitlab': return `/-/issues/${issue.number}`
  }
}

export function issueStatus(tracker: Pick<Tracker, 'states'>, issue: Pick<TrackerIssue, 'state' | 'labels'>): string {
  const status = tracker.states.find(state => state.name === issue.state)?.status ?? 'open'
  // GitHub and GitLab only know open and closed. Labels such as status::in_progress add the rest.
  const label = issue.labels.find(name => name.startsWith('status::'))
  return status === 'open' && label ? label.slice('status::'.length) : status
}

export type SyncState =
  | 'in-sync'
  /** The issue has no bead yet. */
  | 'not-linked'
  | 'changed-upstream'
  | 'changed-local'
  | 'changed-both'
  /** Closed in the tracker while the bead is still open. */
  | 'closed-upstream'

export function syncState(
  upstream: { status: string; updatedAt: string }, bead: Pick<SeedIssue, 'status' | 'updated_at'> | undefined, lastSync: string,
): SyncState {
  if (!bead) return 'not-linked'
  const since = Date.parse(lastSync)
  const upstreamChanged = Date.parse(upstream.updatedAt) > since
  const beadChanged = Date.parse(bead.updated_at) > since
  if (upstreamChanged && beadChanged) return 'changed-both'
  if (upstreamChanged) return upstream.status === 'closed' && bead.status !== 'closed' ? 'closed-upstream' : 'changed-upstream'
  return beadChanged ? 'changed-local' : 'in-sync'
}

export interface TrackerLink<Bead> {
  tracker: TrackerId
  key: string
  url: string
  issue: TrackerIssue
  /** The state of the issue as a bead status. */
  status: string
  bead: Bead | null
  change: string | null
  pullRequest: (TrackerPullRequest & { url: string }) | null
  sync: SyncState
}

/** Every issue of the trackers with the bead, change and pull request that belong to it. */
export function trackerLinks<Bead extends Pick<SeedIssue, 'id' | 'status' | 'updated_at'>>(
  trackers: Record<TrackerId, Tracker>, beads: Bead[],
): TrackerLink<Bead>[] {
  const byId = new Map(beads.map(bead => [bead.id, bead]))
  return TRACKER_IDS.flatMap(id => {
    const tracker = trackers[id]
    return tracker.issues.map(issue => {
      const bead = issue.bead ? byId.get(issue.bead) : undefined
      const status = issueStatus(tracker, issue)
      const { pullRequest } = issue
      return {
        tracker: id,
        key: issueKey(id, tracker, issue),
        url: tracker.web + issuePath(id, tracker, issue),
        issue,
        status,
        bead: bead ?? null,
        change: issue.change,
        // The code is on GitHub, except for the repository that uses GitLab.
        pullRequest: pullRequest
          ? { ...pullRequest, url: id === 'gitlab' ? `${tracker.web}/-/merge_requests/${pullRequest.number}` : `${trackers.github.web}/pull/${pullRequest.number}` }
          : null,
        sync: syncState({ status, updatedAt: issue.updatedAt }, bead, tracker.lastSync),
      }
    })
  })
}
