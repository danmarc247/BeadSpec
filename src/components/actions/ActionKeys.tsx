import { useEffect } from 'react'
import { useActiveProject } from '../../hooks/useProject'
import { findAction, hasOptions, offer } from '../../lib/actions/registry'
import { activeTabId, useWorkspaceStore } from '../../stores/workspace'
import { parseDocTabId } from '../../utils/paneTree'
import { useViews } from '../layout/useViews'
import { useShortcut } from '../shortcuts/useShortcut'
import { useToast } from '../ui/useToast'
import { openPalette, useCurrentIssue } from './uiState'
import { useActionContext, WORK_VIEWS } from './useActionContext'

/** The keys of the action list. An action that needs a value continues in the command palette. */
export function ActionKeys() {
  const getContext = useActionContext()
  const { toast } = useToast()
  const project = useActiveProject()
  const activeTab = useWorkspaceStore(activeTabId)

  useEffect(() => {
    const isIssue = activeTab !== null && !parseDocTabId(activeTab) && !activeTab.startsWith('epic:')
    if (isIssue) useCurrentIssue.setState({ project, id: activeTab, from: 'tab' })
    else if (useCurrentIssue.getState().from === 'tab') useCurrentIssue.setState({ id: null })
  }, [project, activeTab])

  const press = (id: string) => {
    const context = getContext()
    const offered = offer(findAction(id), context)
    if (!offered) {
      if (id.startsWith('issue.')) toast('Highlight or open an issue first')
      return
    }
    const { action, reason } = offered
    if (reason) toast(reason)
    else if (hasOptions(action)) openPalette({ actionId: id, issues: context.issues })
    else action.run(context)
  }

  // Other views have their own meaning for these letters, such as accepting a requirement.
  const inWorkView = WORK_VIEWS.has(useViews().activeView)
  useShortcut('newIssue', () => press('create.issue'))
  useShortcut('setPriority', () => press('issue.priority'), inWorkView)
  useShortcut('assign', () => press('issue.assign'), inWorkView)
  useShortcut('addLabel', () => press('issue.addLabel'), inWorkView)
  useShortcut('editDescription', () => press('issue.edit'), inWorkView)
  useShortcut('writeComment', () => press('issue.comment'), inWorkView)
  useShortcut('undo', () => press('app.undo'))
  return null
}
