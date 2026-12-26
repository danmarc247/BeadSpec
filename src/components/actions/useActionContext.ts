import { useCallback, useEffect, useRef } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { Task, TaskDetail } from '../../bindings'
import { useAppStateValue, useSetAppState } from '../../contexts/HashStateContext'
import { useSettings } from '../../contexts/SettingsContext'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { projectRef, useIssueChanges } from '../../hooks/useIssueChanges'
import { undoListKey, useToolActions } from '../../hooks/useToolActions'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useMarkAllSeen } from '../../hooks/useUnseen'
import { useActiveProject, useHasBeads, useProjectStore } from '../../hooks/useProject'
import { useProjectIntegrations } from '../../hooks/useProjectIntegrations'
import { useWebEditor } from '../../hooks/useWebEditor'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { claimTask, commands, unwrap } from '../../ipc'
import type { ActionContext, ActionServices } from '../../lib/actions/registry'
import { errorMessage } from '../../lib/errorMessage'
import type { IssueInfo } from '../../lib/issueChanges'
import { formatAbsolute } from '../../lib/format/date'
import { useChangeHistory } from '../../stores/changeHistory'
import { draftKey, getDraft, startDraft } from '../../stores/fieldDrafts'
import { openHelp, topicPage } from '../../stores/help'
import { openChangePrompt } from '../../stores/changePrompt'
import { openLearn } from '../../stores/learn'
import { isGitContextLabel, useModuleSettingsStore } from '../../stores/moduleSettings'
import { openAddProject } from '../../stores/addProject'
import { openSetup } from '../../stores/onboarding'
import { openCityDispatch, openConvoyRequest } from '../../stores/cityDispatch'
import { openCodeScan } from '../../stores/codeScan'
import { openNewIssue } from '../../stores/newIssue'
import { openSampleProject } from '../../stores/sampleProject'
import { useSelection } from '../../stores/selection'
import { useWorkspaceStore } from '../../stores/workspace'
import { useViews } from '../layout/useViews'
import { openSettingsDialog } from '../settings/SettingsDialog'
import { showSettings } from '../../stores/settingsWindow'
import { useViewTopic } from '../help/useHelp'
import { useToast } from '../../stores/toasts'
import { useCurrentIssue } from './uiState'

/** Views that show issues in tabs. Only there an action can be about the open or ticked issues. */
export const WORK_VIEWS = new Set(['all', 'focus', 'ready', 'board'])
/** Older actions are undone only after the person has seen which one it is. */
const STARTED = Date.now()
/** Actions whose issues were changed by others since then. Ctrl+Z goes on to the one before. */
const passedOver = new Set<string>()
/** A key that is held down must not undo one change after the other. */
let isUndoing = false
const NO_ISSUES: readonly IssueInfo[] = []

/** Issues by id from what is loaded already. Actions never start a load of the whole project. */
function loadedIssues(client: QueryClient, project: string, ids: Iterable<string>): IssueInfo[] {
  const wanted = new Set(ids)
  if (wanted.size === 0) return []
  const listed = client.getQueryData<{ tasks: Task[] }>(['tasks', project])?.tasks ?? []
  const found = new Map<string, IssueInfo>()
  for (const task of listed) if (wanted.has(task.id)) found.set(task.id, task)
  return [...wanted].flatMap(id => found.get(id) ?? client.getQueryData<TaskDetail>(['task', project, id]) ?? [])
}

/**
 * Wait for a field that a view is about to show, then give it the focus. Even one that is there
 * already has to wait: the menu the action came from gives the focus back when it closes.
 */
function focusWhenShown(selector: string, tries = 60) {
  setTimeout(() => {
    const element = document.querySelector<HTMLElement>(selector)
    if (element) element.focus()
    else if (tries > 0) focusWhenShown(selector, tries - 1)
  }, 50)
}

/**
 * Returns a function that describes the present moment to the action list: the project, its
 * modules, and the issues an action is about. It is asked when an action is offered or run,
 * so a key pressed right after a change sees the new values.
 */
export function useActionContext(): (issues?: readonly IssueInfo[]) => ActionContext {
  const client = useQueryClient()
  const { toast } = useToast()
  const setState = useSetAppState()
  const { settings } = useSettings()
  const { reachable, activeView } = useViews()
  const { openTask } = useOpenTask()
  const { apply, review, undo } = useIssueChanges()
  const markAllSeen = useMarkAllSeen()
  const toolActions = useToolActions()
  const project = useActiveProject()
  const hasBeads = useHasBeads()
  const { data: saved = [] } = useQuery({
    queryKey: undoListKey(project), queryFn: () => unwrap(commands.listUndo(project!)), enabled: Boolean(project) && hasBeads, staleTime: Infinity, retry: false,
  })
  const { openspec, gascity, git } = useProjectIntegrations(project)
  const isViewOnly = useIsViewOnly(project)
  const webEditor = useWebEditor(project)
  const role = useModuleSettingsStore(state => state.role)
  const viewTopic = useViewTopic()
  const openChange = useAppStateValue(state => state.openspec?.change) ?? null
  const actor = settings.actor.trim()

  const undoLatest = async () => {
    const own = useChangeHistory.getState().entries.filter(entry => entry.project.path === project)
    const entry = project && hasBeads
      ? (await unwrap(commands.listUndo(project)).catch(() => [])).find(({ id }) => !passedOver.has(id))
      : undefined
    if (!project || !entry || (entry.made_at ?? 0) < (own[own.length - 1]?.at ?? 0)) return undo()
    const undoIt = async () => {
      if (await toolActions.undo(projectRef(project), entry.id) === 'changed_since') passedOver.add(entry.id)
    }
    if ((entry.made_at ?? 0) >= STARTED) return undoIt()
    toast(`Last action, ${formatAbsolute(entry.made_at ?? 0)}: ${entry.title}`, { action: { label: 'Undo it', onClick: () => void undoIt() }, undoes: entry.id, duration: 10_000 })
  }

  const undoLast = async () => {
    if (isUndoing) return
    isUndoing = true
    try {
      await undoLatest()
    } finally {
      isUndoing = false
    }
  }

  const read = (given?: readonly IssueInfo[]): ActionContext => {
    const inWorkView = hasBeads && WORK_VIEWS.has(activeView)
    const selection = useSelection.getState()
    const current = useCurrentIssue.getState()
    const selected = project && inWorkView && selection.project === project ? loadedIssues(client, project, selection.ids) : NO_ISSUES
    const fromSelection = given === undefined && selected.length > 0
    const issues = given ?? (fromSelection ? selected
      : project && inWorkView && current.project === project && current.id ? loadedIssues(client, project, [current.id]) : NO_ISSUES)

    const change = project && activeView === 'changes' ? openChange : null

    const showIssue = (id: string) => {
      openTask(id)
      const { activePaneId, setInnerSubTab } = useWorkspaceStore.getState()
      setInnerSubTab(activePaneId, id, 'details')
    }
    const fieldOf = (id: string, label: string) => `[data-issue-detail="${id.replace(/["\\]/g, '')}"] textarea[aria-label="${label}"]`

    const services: ActionServices = {
      apply: (targets, change) => void apply(project, targets, change),
      review: (targets, change) => review(project, targets, change),
      markAllSeen: () => { setState({ changedOnly: undefined }); void markAllSeen() },
      undo: () => void undoLast(),
      startToolAction: (id, targets) => { if (project) void toolActions.start(projectRef(project), id, targets) },
      claim: async issue => {
        if (!project) return
        try {
          await claimTask(project, issue.id)
          toast(`${issue.id} is yours and in progress`)
        } catch (error) {
          toast(`Could not claim ${issue.id}: ${errorMessage(error)}`)
        } finally {
          void invalidateProjectData(client, project)
        }
      },
      sendToCity: targets => {
        if (!project || targets.length === 0) return
        const [first] = targets
        const title = targets.length === 1 ? first.title : `${first.title} and ${targets.length - 1} more`
        // The menu gives the focus back when it closes, so the dialog comes after that.
        setTimeout(() => openCityDispatch({ project, change: null, issues: targets.map(({ id }) => id), title }))
      },
      createConvoy: targets => {
        if (project) setTimeout(() => openConvoyRequest({ project, city: null, issues: targets.map(({ id, title }) => ({ id, title })) }))
      },
      openIssue: openTask,
      editDescription: async issue => {
        if (!project) return
        showIssue(issue.id)
        const key = draftKey(project, issue.id)
        try {
          const { description } = await client.fetchQuery({
            queryKey: ['task', project, issue.id], queryFn: () => unwrap(commands.getTask(project, issue.id)), staleTime: 30_000,
          })
          // Text that was being written is worth more than a fresh start.
          if (!getDraft(key)) startDraft(key, description ?? '')
          focusWhenShown(fieldOf(issue.id, 'Description, markdown source'))
        } catch (error) {
          toast(`Could not open ${issue.id}: ${errorMessage(error)}`)
        }
      },
      writeComment: issue => {
        showIssue(issue.id)
        focusWhenShown(fieldOf(issue.id, 'Add a comment'))
      },
      toggleSelected: ids => { if (project) for (const id of ids) useSelection.getState().toggle(project, id) },
      copy: (text, what) => {
        navigator.clipboard.writeText(text).then(() => toast(`Copied ${what}`), () => toast('Could not copy to the clipboard'))
      },
      newIssue: parent => openNewIssue(project, parent),
      // The palette gives the focus back when it closes, so the dialog comes after that.
      importCodeScan: () => setTimeout(() => openCodeScan(project)),
      show: setState,
      openSettings: (section, setting) => section ? showSettings(section, setting) : openSettingsDialog(),
      openHelp: () => openHelp(topicPage(viewTopic)),
      showPrompt: () => { if (project && change) setTimeout(() => openChangePrompt(project, change)) },
      openLearn: () => openLearn(),
      openSample: sample => setTimeout(() => openSampleProject(sample)),
      openShortcuts: () => openHelp({ kind: 'shortcuts' }),
      switchProject: () => useProjectStore.getState().setSwitcherOpen(true),
      // The palette gives the focus back when it closes, so the dialog comes after that.
      addProject: () => setTimeout(openAddProject),
      openSetup: () => setTimeout(openSetup),
      refresh: () => void client.invalidateQueries(),
    }

    return {
      project: project ? projectRef(project) : null,
      hasBeads,
      isViewOnly,
      webEditor,
      modules: { openspec, gascity, git, ruflo: reachable.some(view => view.id === 'memory'), tracker: reachable.some(view => view.id === 'tracker'), sessions: reachable.some(view => view.id === 'past-sessions') },
      audience: role,
      actor,
      views: reachable,
      change,
      issues,
      fromSelection,
      canUndo: useChangeHistory.getState().entries.length > 0 || saved.length > 0,
      today: new Date(),
      known: () => {
        const listed = (project && client.getQueryData<{ tasks: Task[] }>(['tasks', project])?.tasks) || []
        const assignees = new Set<string>()
        const labels = new Set<string>()
        for (const task of listed) {
          if (task.assignee) assignees.add(task.assignee)
          for (const label of task.labels) if (git || !isGitContextLabel(label)) labels.add(label)
        }
        const sorted = (names: Set<string>) => [...names].sort((a, b) => a.localeCompare(b))
        return { assignees: sorted(assignees), labels: sorted(labels) }
      },
      services,
    }
  }

  const latest = useRef(read)
  useEffect(() => { latest.current = read })
  return useCallback(issues => latest.current(issues), [])
}
