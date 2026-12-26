import { viewOnlyExplanation } from '../projectGovernance'
import { APP_ACTIONS } from './appActions'
import { ISSUE_ACTIONS } from './issueActions'
import { TOOL_ACTION_LIST } from './toolActions'
import { actionLabel, type Action, type ActionContext, type RiskLevel } from './types'

export * from './types'

/** Everything the app can do for the user. Buttons, menus, the command palette and keys all read this list. */
export const ACTIONS: readonly Action[] = [...ISSUE_ACTIONS, ...TOOL_ACTION_LIST, ...APP_ACTIONS]

const BY_ID = new Map(ACTIONS.map(action => [action.id, action]))

export function findAction(id: string): Action {
  const action = BY_ID.get(id)
  if (!action) throw new Error(`There is no action ${id}`)
  return action
}

export interface OfferedAction {
  action: Action
  label: string
  /** Why it cannot be used now, or null when it can. */
  reason: string | null
}

const EXTRA_MUTATING_ACTIONS = new Set([
  'create.issue',
  'create.codeScan',
  'issue.edit',
  'issue.comment',
  'issue.newChild',
  'app.undo',
])

function isMutatingAction(action: Action): boolean {
  return action.undo !== 'nothing' || EXTRA_MUTATING_ACTIONS.has(action.id)
}

const WEB_ISSUE_ACTIONS = new Set([
  'issue.status', 'issue.priority', 'issue.assign', 'issue.addLabel', 'issue.removeLabel',
  'issue.close', 'issue.edit', 'issue.comment', 'issue.newChild', 'issue.flag',
])

/** One action as it is offered here, or null when it makes no sense here or its module is off. */
export function offer(action: Action, context: ActionContext): OfferedAction | null {
  if (action.module && !context.modules[action.module]) return null
  if (action.applies && !action.applies(context)) return null
  const allowedInEditor = context.webEditor && (action.id === 'create.issue'
    || (context.issues.length === 1 && WEB_ISSUE_ACTIONS.has(action.id)))
  const restricted = context.isViewOnly && !allowedInEditor && isMutatingAction(action)
  const reason = action.unavailable?.(context) ?? (restricted ? viewOnlyExplanation() : null)
  return { action, label: actionLabel(action, context.audience), reason }
}

export function offeredActions(context: ActionContext, group?: Action['group']): OfferedAction[] {
  return ACTIONS.flatMap(action => (group && action.group !== group ? [] : offer(action, context) ?? []))
}

/** Several issues are always shown before they change. */
export function levelFor(action: Action, issueCount: number): RiskLevel {
  return action.level === 'A' && action.group === 'issue' && action.undo !== 'nothing' && issueCount > 1 ? 'B' : action.level
}

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/**
 * How well a text fits what was typed: every typed word has to start a word of it.
 * Zero is no match; words of the label count more than the extra keywords.
 */
export function matchScore(query: string, label: string, keywords = ''): number {
  const typed = words(query)
  const inLabel = words(label)
  const inKeywords = words(keywords)
  let score = 1
  for (const word of typed) {
    if (inLabel[0]?.startsWith(word)) score += 4
    else if (inLabel.some(candidate => candidate.startsWith(word))) score += 3
    else if (inKeywords.some(candidate => candidate.startsWith(word))) score += 1
    else return 0
  }
  return score
}
