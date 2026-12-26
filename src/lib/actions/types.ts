import type { AppHashState } from '../hashState'
import type { IssueInfo } from '../issueChanges'
import type { ShortcutId } from '../shortcuts'
import type { IconName } from '../../components/ui/Icon'
import type { ViewItem } from '../../components/layout/viewSelection'
import type { IssueChange } from '../../bindings'
import type { ProjectRef } from '../../stores/changeHistory'

export type ModuleId = 'openspec' | 'gascity' | 'git' | 'ruflo' | 'tracker' | 'sessions'
export type Audience = 'manager' | 'developer'

/**
 * How much stands between the click and the effect.
 * A: takes effect at once. With several issues it is shown first, like B.
 * B: a dialog shows what will happen, then one more click.
 * C: a dialog names the object and the consequences, and starts on Cancel. Never on a single key.
 */
export type RiskLevel = 'A' | 'B' | 'C'

/** `real`: Undo restores what was there. A sentence: why there is no undo. `nothing`: it changes no data. */
export type UndoKind = 'real' | 'nothing' | { none: string }

/** What an action can do in the app. Kept apart from the table, so that it can be tested without a window. */
export interface ActionServices {
  /** Change issues of the active project; see useIssueChanges. */
  apply: (issues: readonly IssueInfo[], change: IssueChange) => void
  review: (issues: readonly IssueInfo[], change: IssueChange) => void
  claim: (issue: IssueInfo) => void
  /** Choose an agent of a Gas City for them. Sends nothing by itself. */
  sendToCity: (issues: readonly IssueInfo[]) => void
  /** Opens the form for a convoy with them. */
  createConvoy: (issues: readonly IssueInfo[]) => void
  undo: () => void
  markAllSeen: () => void
  /** Run an action from TOOL_ACTIONS; see useToolActions. */
  startToolAction: (id: string, issues: readonly IssueInfo[]) => void
  openIssue: (id: string, options?: { pin?: boolean }) => void
  editDescription: (issue: IssueInfo) => void
  writeComment: (issue: IssueInfo) => void
  toggleSelected: (ids: readonly string[]) => void
  copy: (text: string, what: string) => void
  newIssue: (parent?: IssueInfo) => void
  importCodeScan: () => void
  show: (state: Partial<AppHashState>) => void
  openSettings: (section?: string, setting?: string) => void
  openHelp: () => void
  /** Shows a prompt for a coding agent about the open change. */
  showPrompt: () => void
  openLearn: () => void
  openSample: (sample?: 'harbor' | 'zipbox') => void
  openShortcuts: () => void
  switchProject: () => void
  addProject: () => void
  openSetup: () => void
  refresh: () => void
}

export interface ActionContext {
  project: ProjectRef | null
  hasBeads: boolean
  /** True when the active project is restricted to View only. */
  isViewOnly?: boolean
  /** Limited exception for the single-issue controls served by the browser editor. */
  webEditor?: boolean
  modules: Readonly<Record<ModuleId, boolean>>
  audience: Audience
  /** The user's own name in Beads. */
  actor: string
  views: readonly ViewItem[]
  /** The OpenSpec change on screen. */
  change: string | null
  /** What the action is about: the ticked issues, or the open one. */
  issues: readonly IssueInfo[]
  /** Whether the issues are the ticked ones. */
  fromSelection: boolean
  canUndo: boolean
  today: Date
  /** Names and labels in use, for the lists to choose from. Asked for only when such a list opens. */
  known: () => { assignees: string[]; labels: string[] }
  services: ActionServices
}

export interface ActionOption {
  id: string
  label: string
  change: IssueChange
  /** Whether every issue already is like that. */
  current?: boolean
}

interface ActionBase {
  id: string
  group: 'issue' | 'create' | 'view' | 'settings' | 'app'
  label: string | Record<Audience, string>
  icon: IconName
  /** More words to find it by. */
  keywords?: string
  shortcut?: ShortcutId
  level: RiskLevel
  /** Where it is in the menu of an issue: `connect` is a page of its own, `remove` comes last. */
  section?: 'change' | 'connect' | 'remove'
  undo: UndoKind
  /** Belongs to a module: without it, the action does not exist. */
  module?: ModuleId
  /** Whether it makes sense here at all. */
  applies?: (context: ActionContext) => boolean
  /** Why it cannot be used now, for something the user can change. */
  unavailable?: (context: ActionContext) => string | null
}

export interface SimpleAction extends ActionBase {
  run: (context: ActionContext) => void
}

/** An action that needs a value first, such as the priority to set. */
export interface ChoiceAction extends ActionBase {
  options: (context: ActionContext) => ActionOption[]
  /** For values that are not in the list. Returns the change, or what is wrong with the text. */
  typed?: { placeholder: string; parse: (text: string, context: ActionContext) => ActionOption | string }
}

export type Action = SimpleAction | ChoiceAction

export const hasOptions = (action: Action): action is ChoiceAction => 'options' in action

export function actionLabel(action: Action, audience: Audience): string {
  return typeof action.label === 'string' ? action.label : action.label[audience]
}
