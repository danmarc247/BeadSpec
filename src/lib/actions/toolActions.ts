import { TOOL_ACTIONS, type ActionInfo } from '../../bindings'
import type { IconName } from '../../components/ui/Icon'
import type { ActionContext, ModuleId, RiskLevel, SimpleAction } from './types'

const CATALOGUE: readonly ActionInfo[] = TOOL_ACTIONS as unknown as readonly ActionInfo[]

const LEVEL: Record<ActionInfo['risk'], RiskLevel> = { reads: 'A', reversible: 'A', consequences: 'B', destroys: 'C' }
const MODULE: Partial<Record<ActionInfo['tool'], ModuleId>> = { gitnexus: 'git', ruflo: 'ruflo' }

const isClosed = ({ issues }: ActionContext) => issues.every(issue => issue.status === 'closed')
const isOpenGate = ({ issues }: ActionContext) =>
  issues.length === 1 && issues[0].task_type === 'gate' && issues[0].status !== 'closed'

/**
 * The actions that the backend describes in src-tauri/src/actions/catalogue.rs, as entries of the
 * action list. Whether one has to be confirmed is decided there: it knows what can be undone.
 */
export const TOOL_ACTION_LIST: readonly SimpleAction[] = CATALOGUE.map(info => {
  const projectWide = info.conditions.includes('project_wide')
  return {
    id: info.id,
    group: projectWide ? 'app' : 'issue',
    module: MODULE[info.tool],
    label: info.label,
    icon: info.icon as IconName,
    keywords: info.keywords,
    section: info.section,
    level: LEVEL[info.risk],
    undo: info.undo.kind === 'none'
      ? (info.risk === 'reads' ? 'nothing' : { none: info.undo.reason })
      : 'real',
    applies: context => {
      if (projectWide) return Boolean(context.project) && (info.tool !== 'beads' || context.hasBeads)
      if (context.issues.length === 0) return false
      if (context.issues.length > 1 && info.conditions.includes('one_issue')) return false
      if (info.conditions.includes('open_gate') && !isOpenGate(context)) return false
      return true
    },
    unavailable: context => (info.conditions.includes('not_closed') && isClosed(context) ? 'Already closed.' : null),
    run: ({ issues, services }) => services.startToolAction(info.id, projectWide ? [] : issues),
  }
})

export function toolAction(id: string): ActionInfo {
  const info = CATALOGUE.find(entry => entry.id === id)
  if (!info) throw new Error(`There is no action ${id}`)
  return info
}
