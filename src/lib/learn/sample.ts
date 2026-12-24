import type { AppHashState } from '../hashState'
import type { IssueTab } from '../../stores/workspace'
import type { SettingsPageId } from '../../components/settings/pages'
import type { WorkspaceRole } from '../../stores/moduleSettings'
import type { AppSettings } from '../../stores/settingsStore'
import { docTabId, epicTabId } from '../../utils/paneTree'

// What the Learn page and the sample app agree on. The sample is the whole app in a frame of its
// own, on the project Harbor with a backend in memory. See src/sample/.

/** An element of the app, by its `data-tour` and, when there are several, its `data-tour-item`. */
export interface Mark {
  readonly tour: string
  readonly item?: string
}

/** What a step shows: a view, perhaps with something open in it. */
export interface Place {
  readonly state: AppHashState
  readonly issue?: { readonly id: string; readonly tab?: IssueTab }
  /** The page of the settings window that is open. */
  readonly settings?: SettingsPageId
  /** Show what the tracker answered, as if the reader had asked it before. */
  readonly trackerRead?: true
  /** The part to outline. */
  readonly mark: Mark
}

/** A change to the sample issues that a step starts with, so that every step can be opened on its own. */
export interface SampleChange {
  readonly issue: string
  readonly status: 'open' | 'in_progress' | 'closed'
  readonly assignee?: string
}

/** Something the reader does in the sample. */
export type Goal =
  /** The address holds these values. `'*'` accepts any value that is set. */
  | { readonly type: 'view'; readonly state: AppHashState | { readonly [key: string]: unknown } }
  /** An issue is open, in `view` when given. */
  | { readonly type: 'open'; readonly issue: string; readonly tab?: IssueTab; readonly view?: 'ready' }
  | { readonly type: 'epic'; readonly change: string }
  | { readonly type: 'document'; readonly change: string; readonly file: string }
  | { readonly type: 'visible'; readonly mark: Mark }
  | { readonly type: 'issue'; readonly id: string; readonly status: string }
  | { readonly type: 'comment'; readonly id: string }
  | { readonly type: 'created' }
  | { readonly type: 'accepted'; readonly change: string }
  | { readonly type: 'review-comment'; readonly change: string }

/** What goals are checked against. */
export interface SampleState {
  readonly hash: AppHashState
  readonly activeTab: string | null
  readonly issueTab: IssueTab
  readonly sees: (mark: Mark) => boolean
  readonly status: (id: string) => string | null
  readonly comments: (id: string) => number
  readonly issues: number
  readonly accepted: (change: string) => number
  readonly reviewComments: (change: string) => number
}

export interface SampleHandle {
  /** Bring the app to a place, and outline the part unless `outline` is false. False when it does not appear. */
  show: (place: Place, outline?: boolean) => Promise<boolean>
  /** Outline the part of the last place after all. */
  point: () => void
  state: () => SampleState
  /** Called after anything on the page or in the project may have changed. Returns how to stop. */
  watch: (listener: () => void) => () => void
}

export type SampleProjectId = 'harbor' | 'zipbox'

export const SAMPLE_PROJECTS: Record<SampleProjectId, { readonly name: string; readonly label: string; readonly summary: string }> = {
  harbor: { name: 'Harbor', label: 'Harbor (full)', summary: 'Full project with many issues, plans and Gas City' },
  zipbox: { name: 'ZipBox', label: 'ZipBox (simple)', summary: 'Small file archive utility with 6 issues and 2 plans' },
}

export interface SampleOptions {
  sample?: SampleProjectId
  role: WorkspaceRole
  theme: AppSettings['theme']
  density: AppSettings['density']
  changes: readonly SampleChange[]
  tracker?: 'jira'
}

declare global {
  interface Window {
    /** Only in the sample app. */
    __BEADSPEC_SAMPLE__?: SampleHandle | 'starting' | 'failed'
  }
}

/** Whether this window is the sample inside the Learn page, which must not open a Learn page of its own. */
export const isSample = () => typeof window !== 'undefined' && window.__BEADSPEC_SAMPLE__ !== undefined

export const selectorOf = ({ tour, item }: Mark) => `[data-tour="${tour}"]${item === undefined ? '' : `[data-tour-item="${item}"]`}`

function matches(want: unknown, have: unknown): boolean {
  if (want === '*') return have !== undefined && have !== null && have !== ''
  if (typeof want !== 'object' || want === null) return want === have
  return Object.entries(want).every(([key, value]) => matches(value, (have as Record<string, unknown> | undefined | null)?.[key]))
}

/** For goals of the kind "one more than before": how many there are now. */
export function countFor(goal: Goal, state: SampleState): number {
  switch (goal.type) {
    case 'comment': return state.comments(goal.id)
    case 'created': return state.issues
    case 'accepted': return state.accepted(goal.change)
    case 'review-comment': return state.reviewComments(goal.change)
    default: return 0
  }
}

/** Whether the reader did it. `before` is the count at the start of the step. */
export function isMet(goal: Goal, now: SampleState, before: number): boolean {
  switch (goal.type) {
    case 'view': return matches(goal.state, now.hash)
    case 'open':
      return isWorkView(now.hash) && now.activeTab === goal.issue && (goal.view === undefined || now.hash.view === goal.view) && (goal.tab === undefined || now.issueTab === goal.tab)
    case 'epic': return isWorkView(now.hash) && now.activeTab === epicTabId(goal.change)
    case 'document': return isWorkView(now.hash) && now.activeTab === docTabId(goal.change, goal.file)
    case 'visible': return now.sees(goal.mark)
    case 'issue': return now.status(goal.id) === goal.status
    case 'comment':
    case 'created':
    case 'accepted':
    case 'review-comment': return countFor(goal, now) > before
  }
}

const isWorkView = ({ view = 'all' }: AppHashState) => view === 'all' || view === 'focus' || view === 'ready' || view === 'board'
