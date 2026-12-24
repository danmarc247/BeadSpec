import { TOOL_ACTIONS, type ActionInfo } from '../../bindings'
import type { IconName } from '../../components/ui/Icon'
import type { ActionContext, RiskLevel, SimpleAction } from './types'

const CATALOGUE: readonly ActionInfo[] = TOOL_ACTIONS as unknown as readonly ActionInfo[]

const LEVEL: Record<ActionInfo['risk'], RiskLevel> = { reads: 'A', reversible: 'A', consequences: 'B', destroys: 'C' }

const isClosed = ({ issues }: ActionContext) => issues.every(issue => issue.status === 'closed')

/**
 * The actions that the backend describes in src-tauri/src/actions/catalogue.rs, as entries of the
 * action list. Whether one has to be confirmed is decided there: it knows what can be undone.
 */
export const TOOL_ACTION_LIST: readonly SimpleAction[] = CATALOGUE.map(info => ({
  id: info.id,
  group: 'issue',
  label: info.label,
  icon: info.icon as IconName,
  keywords: info.keywords,
  section: info.section,
  level: LEVEL[info.risk],
  undo: info.risk === 'reads' ? 'nothing' : 'real',
  applies: ({ issues }) => issues.length > 0 && (issues.length === 1 || !info.conditions.includes('one_issue')),
  unavailable: context => (info.conditions.includes('not_closed') && isClosed(context) ? 'Already closed.' : null),
  run: ({ issues, services }) => services.startToolAction(info.id, issues),
}))

export function toolAction(id: string): ActionInfo {
  const info = CATALOGUE.find(entry => entry.id === id)
  if (!info) throw new Error(`There is no action ${id}`)
  return info
}
