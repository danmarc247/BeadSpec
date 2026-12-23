import type { Tracker, TrackerData, TrackerId, TrackerIssue, TrackerPerson, TrackerPullRequest } from '../../test-data/trackers.ts'

export interface MockIssue extends TrackerIssue {
  /** Identifier that is unique in the whole service, unlike `number`. */
  id: number
  /** Numbers of the issues that block this one. */
  blockedBy: number[]
  /** Numbers of the sub-issues. */
  children: number[]
  milestone: number | null
  /** The description as Jira stores it, if a program sent one. */
  document?: unknown
}

export interface MockMilestone {
  id: number
  iid: number
  title: string
  description: string
  closed: boolean
  updatedAt: string
}

export type IssueFields = Partial<Omit<MockIssue, 'id' | 'number'>>

/** The issues of one mock server, in memory. */
export class IssueStore {
  readonly id: TrackerId
  readonly tracker: Tracker
  readonly people: Record<string, TrackerPerson>
  readonly pullRequests: TrackerPullRequest[]
  private readonly issues = new Map<number, MockIssue>()
  private readonly milestones = new Map<number, MockMilestone>()

  constructor(id: TrackerId, { people, trackers }: TrackerData) {
    this.id = id
    this.tracker = trackers[id]
    this.people = people
    // The pull requests of every tracker except GitLab are on GitHub.
    this.pullRequests = (id === 'gitlab' ? [trackers.gitlab] : [trackers.linear, trackers.jira, trackers.github])
      .flatMap(tracker => tracker.issues.flatMap(issue => issue.pullRequest ?? []))
    this.reset()
  }

  /** Goes back to the issues of the sample project. */
  reset() {
    this.issues.clear()
    this.milestones.clear()
    for (const issue of structuredClone(this.tracker.issues)) this.issues.set(issue.number, this.complete(issue))
  }

  all(): MockIssue[] {
    return [...this.issues.values()].sort((a, b) => a.number - b.number)
  }

  get(number: number): MockIssue | undefined {
    return this.issues.get(number)
  }

  byId(id: number): MockIssue | undefined {
    return this.all().find(issue => issue.id === id)
  }

  isClosed(issue: Pick<MockIssue, 'state'>): boolean {
    return this.tracker.states.find(state => state.name === issue.state)?.status === 'closed'
  }

  create(fields: IssueFields): MockIssue {
    // GitHub numbers issues and pull requests together.
    const taken = [...this.issues.keys(), ...(this.id === 'github' ? this.pullRequests.map(pull => pull.number) : [])]
    const number = Math.max(0, ...taken) + 1
    const now = new Date().toISOString()
    const issue = this.complete({
      number, title: '', description: '', type: 'task', state: this.tracker.states[0].name, priority: 2, labels: [],
      assignee: null, bead: null, change: null, createdAt: now, updatedAt: now,
    })
    this.issues.set(number, issue)
    return this.update(number, { updatedAt: now, ...fields })
  }

  /** Changes an issue the way a person or program would: its update time moves too. */
  update(number: number, fields: IssueFields): MockIssue {
    const issue = this.issues.get(number)
    if (!issue) throw new Error(`The mock has no issue ${number}`)
    Object.assign(issue, { updatedAt: new Date().toISOString() }, fields)
    if ('description' in fields && !('document' in fields)) delete issue.document
    if (this.isClosed(issue)) issue.closedAt ??= issue.updatedAt
    else delete issue.closedAt
    return issue
  }

  allMilestones(): MockMilestone[] {
    return [...this.milestones.values()]
  }

  saveMilestone(id: number | null, fields: Partial<Omit<MockMilestone, 'id' | 'iid'>>): MockMilestone | undefined {
    const iid = this.milestones.size + 1
    const found = id === null
      ? { id: 600 + iid, iid, title: '', description: '', closed: false, updatedAt: '' }
      : this.milestones.get(id)
    if (!found) return undefined
    const milestone = { ...found, ...fields, updatedAt: new Date().toISOString() }
    this.milestones.set(milestone.id, milestone)
    return milestone
  }

  private complete(issue: TrackerIssue): MockIssue {
    return { ...issue, id: 90_000 + issue.number, blockedBy: [], children: [], milestone: null }
  }
}
