// @vitest-environment jsdom
import { act } from 'react'
import { emit } from '@tauri-apps/api/event'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChangeSummary, Task } from '../../bindings'
import { HashStateProvider } from '../../contexts/HashStateContext'
import { SettingsProvider } from '../../contexts/SettingsContext'
import { decodeHash } from '../../lib/hashState'
import { useLiveRefresh } from '../../hooks/useLiveRefresh'
import { useProjectStore } from '../../hooks/useProject'
import { useTasks } from '../../hooks/useTasks'
import { commands, listChangeSummaries } from '../../ipc'
import { isToolNote } from '../../lib/notifications/note'
import { ownActions } from '../../lib/notifications/ownActions'
import { useLiveModeStore } from '../../stores/liveModeStore'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useNotificationStore } from '../../stores/notificationStore'
import { DEFAULT_SETTINGS, type NotificationPrefs } from '../../stores/settingsStore'
import { activeTabId, useWorkspaceStore } from '../../stores/workspace'
import { cleanUp, mockBackend, render } from '../../test/render'
import { activityChannel } from '../activity-feed/activityCache'
import { ToastContainer } from '../ui/Toast'
import { useToastStore } from '../ui/useToast'
import { FinishedWorkNotifier } from './FinishedWorkNotifier'
import { NotificationBell } from './NotificationBell'

const HARBOR = '/projects/harbor'
const TIDEPOOL = '/projects/tidepool'
const PLAN = 'openspec:add-berth-reservations'

const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: `Title of ${id}`, status: 'open', priority: 2, task_type: 'task', assignee: null, due_at: null, labels: [],
  worker_provenance: null, is_system: false, run_id: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...over,
})
const plan = (slug: string, done: number, total: number, is_archived = false): ChangeSummary => ({
  info: { name: is_archived ? `2026-12-23-${slug}` : slug, slug, is_archived, has_proposal: true, has_design: false, has_tasks: true, task_files: ['tasks.md'], last_modified: null, specs: [] },
  tasks: { state: 'counted', done, total },
  beads: { state: 'not_imported' },
})

/** What the backend holds. Tests change it like other people and agents do. */
let issues: Record<string, Task[]>
let plans: ChangeSummary[]
let calls: string[]
let client: QueryClient
let isOffline = false
/** Set when the backend can tell whether its issues changed. */
let revision: number | null = null

const close = (...ids: string[]) => {
  for (const project of Object.keys(issues)) {
    issues[project] = issues[project].map(entry => (ids.includes(entry.id) ? { ...entry, status: 'closed' } : entry))
  }
}

function Views({ withPlans }: { withPlans: boolean }) {
  const project = useProjectStore(s => s.activeProject)
  useTasks()
  useLiveRefresh(project ?? undefined)
  useQuery({ queryKey: ['openspec-change-summaries', project], queryFn: () => listChangeSummaries(project!), enabled: withPlans && !!project })
  return null
}

async function start({ prefs = {}, withPlans = true, live = true, onPlans }: {
  prefs?: Partial<NotificationPrefs>; withPlans?: boolean; live?: boolean; onPlans?: () => void | Promise<void>
} = {}) {
  mockBackend({
    stored: { settings: { ...DEFAULT_SETTINGS, notificationPrefs: { ...DEFAULT_SETTINGS.notificationPrefs, ...prefs } } },
    handlers: {
      list_tasks: ({ projectPath }) => {
        calls.push('list_tasks')
        if (isOffline) throw 'connection refused'
        const tasks = structuredClone(issues[String(projectPath)])
        return { tasks, total_count: tasks.length, revision: revision ?? 1 }
      },
      get_issue_revision: () => { if (revision === null) throw 'not available'; return revision },
      list_change_summaries: async () => { calls.push('list_change_summaries'); await onPlans?.(); return { revision: 1, beads_error: null, changes: structuredClone(plans) } },
      // Somebody else has just closed "x".
      change_issues: ({ issues: wanted }) => {
        const ids = (wanted as { id: string }[]).map(({ id }) => id)
        close(...ids)
        return ids.map(id => ({ id, outcome: id === 'x' ? { kind: 'unchanged' } : { kind: 'changed', before: null, after: null } }))
      },
      undo_issue_change: ({ before }) => {
        const { id, status } = before as { id: string; status: string }
        issues[HARBOR] = issues[HARBOR].map(entry => (entry.id === id ? { ...entry, status } : entry))
        return { kind: 'undone', now: before }
      },
    },
  })
  useLiveModeStore.getState().setEnabled(live)
  await render(
    <QueryClientProvider client={client}>
      <SettingsProvider>
        <HashStateProvider>
          <Views withPlans={withPlans} />
          <FinishedWorkNotifier />
          <NotificationBell />
          <ToastContainer />
        </HashStateProvider>
      </SettingsProvider>
    </QueryClientProvider>,
  )
  await pass(100)
}

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
/** One round of Live Mode, and the short wait for the other lists. */
const refresh = () => pass(5_600)
const toastText = () => [...document.querySelectorAll('[data-toast]')].map(el => el.textContent!.replace(/Open( list)?$/, ''))
const buttons = () => [...document.querySelectorAll<HTMLElement>('button')]
const name = (el: HTMLElement) => el.getAttribute('aria-label') ?? el.textContent ?? ''
const find = (pattern: string | RegExp) => buttons().find(el => (typeof pattern === 'string' ? name(el) === pattern : pattern.test(name(el))))
const click = async (pattern: string | RegExp) => {
  const target = find(pattern)
  if (!target) throw new Error(`No button ${pattern}: ${buttons().map(name).join(' | ')}`)
  await act(async () => { target.focus(); target.click() })
  await pass(200)
}
const bell = () => name(find(/^Notifications/)!)
const history = (project = HARBOR) => useNotificationStore.getState().notes[project] ?? []
const seen = (id: string) => ({ id, status: 'open', priority: 2, assignee: null })
const setVisibility = async (state: DocumentVisibilityState) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-23T12:00:00Z'))
  window.location.hash = ''
  calls = []
  isOffline = false
  revision = null
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  issues = {
    [HARBOR]: [
      task('e', { task_type: 'epic', title: 'Berth reservations', labels: [PLAN] }),
      ...['a', 'b', 'c', 'd'].map(id => task(id, { labels: [PLAN] })),
      task('x'), task('old', { status: 'closed' }), task('gate', { is_system: true }),
    ],
    [TIDEPOOL]: [task('t1'), task('t2', { status: 'closed' })],
  }
  plans = [plan('wind-warnings', 1, 4), plan('tides', 4, 4)]
  useNotificationStore.setState({ notes: {}, panelOpen: false, expandedId: null })
  useToastStore.setState({ toasts: [] })
  useModuleSettingsStore.getState().reset()
  useProjectStore.setState({ activeProject: HARBOR, capabilities: null })
})

afterEach(async () => {
  await setVisibility('visible')
  await pass(120_000)
  await act(async () => useLiveModeStore.getState().reset())
  client.clear()
  await cleanUp()
})

describe('news while Live Mode is on', () => {
  it('shows one finished issue, and opens it', async () => {
    await start()
    await refresh()
    expect(toastText()).toEqual([])
    const focused = document.activeElement
    close('x')
    await refresh()
    expect(toastText()).toEqual(['Title of xIssue finished'])
    expect(document.activeElement).toBe(focused)
    expect(bell()).toBe('Notifications, 1 new')
    await click('Open')
    expect(activeTabId(useWorkspaceStore.getState())).toBe('x')
    expect(bell()).toBe('Notifications')
  })

  it('names who closed it when the Beads journal reports it', async () => {
    await start()
    close('x')
    const record = { seq: 9, op: 'close', issue_id: 'x', actor: 'harbor/coder-1' }
    await act(async () => emit(activityChannel(HARBOR), {
      id: 'bd:journal:9', ts: '', kind: 'bd.close', source: 'bd', summary: '', detail: JSON.stringify(record), correlation_id: 'x',
    }))
    await refresh()
    expect(toastText()).toEqual(['Title of xIssue finished by harbor/coder-1'])
  })

  it('bundles several, and lists them under the bell', async () => {
    await start()
    close('a', 'b', 'c')
    await refresh()
    expect(toastText()).toEqual(['3 issues finished in Berth reservationsTitle of a, Title of b and 1 more'])
    await click('Open list')
    const items = document.querySelector('ul[aria-label="3 issues finished in Berth reservations"]')!
    expect(items.querySelectorAll('li')).toHaveLength(3)
    await click(/^Title of bIssue finished/)
    expect(activeTabId(useWorkspaceStore.getState())).toBe('b')
    expect(find(/^Title of b/)).toBeUndefined()
  })

  it('adds later news to the message on screen instead of stacking messages', async () => {
    await start()
    close('a')
    await refresh()
    close('b', 'c', 'd')
    await refresh()
    expect(toastText()).toEqual(['4 issues finished in Berth reservationsAll issues of this plan are finished'])
    expect(history()).toHaveLength(1)
    await pass(20_000)
    expect(toastText()).toEqual([])
    close('x')
    await refresh()
    expect(toastText()).toEqual(['Title of xIssue finished'])
    expect(history()).toHaveLength(2)
  })

  it('reports finished and closed plans together with issues, and opens the archived folder', async () => {
    await start()
    close('x')
    plans = [plan('wind-warnings', 4, 4), plan('tides', 4, 4, true)]
    await refresh()
    expect(toastText()).toEqual(['1 issue and 1 plan finished, 1 plan closedWind warnings, Tides and 1 more'])
    await click('Open list')
    await click(/^TidesPlan closed/)
    expect(decodeHash(window.location.hash).state).toMatchObject({ view: 'changes', openspec: { change: '2026-12-23-tides' } })
  })

})

describe('plans while no view shows them', () => {
  const planCalls = () => calls.filter(call => call === 'list_change_summaries').length

  it('reports a finished and then an archived plan', async () => {
    await start({ withPlans: false })
    await refresh()
    plans = [plan('wind-warnings', 4, 4), plan('tides', 4, 4)]
    await pass(21_000)
    expect(toastText()).toEqual(['Wind warningsPlan finished: all tasks are done'])
    plans = [plan('wind-warnings', 4, 4), plan('tides', 4, 4, true)]
    await pass(21_000)
    expect(history().flatMap(note => isToolNote(note) ? [] : note.items.map(item => [item.id, item.how])))
      .toEqual(expect.arrayContaining([['tides', 'closed'], ['wind-warnings', 'finished']]))
  })

  it.each([[5_000, 9], [15_000, 9], [30_000, 5]] as const)('with Live at %i ms asks at least %i times in 3 minutes, 15 seconds apart', async (interval, atLeast) => {
    useLiveModeStore.getState().setIntervalMs(interval)
    const times: number[] = []
    await start({ withPlans: false, onPlans: () => { times.push(Date.now()) } })
    await pass(180_000)
    expect(times.length).toBeGreaterThanOrEqual(atLeast)
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(15_000)
  })

  it('asks a slow project less often and never twice at once', async () => {
    let running = 0
    let most = 0
    const times: number[] = []
    await start({ withPlans: false, onPlans: async () => {
      times.push(Date.now())
      most = Math.max(most, ++running)
      await new Promise(resolve => setTimeout(resolve, 6_000))
      running--
    } })
    await pass(150_000)
    expect(most).toBe(1)
    expect(times.length).toBeGreaterThan(1)
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(60_000)
  })

  it('goes on after an error', async () => {
    let fails = true
    await start({ withPlans: false, onPlans: () => { if (fails) throw 'connection refused' } })
    await pass(30_000)
    fails = false
    await pass(21_000)
    plans = [plan('wind-warnings', 4, 4)]
    await pass(21_000)
    expect(toastText()).toEqual(['Wind warningsPlan finished: all tasks are done'])
  })

  it('does not ask while Live, OpenSpec, or messages about plans are off, or the window is hidden', async () => {
    const isSilent = async () => {
      const before = planCalls()
      await pass(60_000)
      expect(planCalls()).toBe(before)
    }
    await start({ withPlans: false, live: false })
    await isSilent()
    await act(async () => useLiveModeStore.getState().setEnabled(true))
    await refresh()
    expect(planCalls()).toBe(1)
    await setVisibility('hidden')
    await isSilent()
    await setVisibility('visible')
    await refresh()
    expect(planCalls()).toBe(2)
    await act(async () => useModuleSettingsStore.getState().setEnableOpenSpec(false))
    await isSilent()
    await cleanUp()
    vi.useFakeTimers()
    for (const prefs of [{ plans: false }, { enabled: false }]) {
      await start({ withPlans: false, prefs })
      await isSilent()
      await cleanUp()
      vi.useFakeTimers()
    }
  })

  it('leaves it to Live Mode while a view shows the plans', async () => {
    const count = async (prefs: Partial<NotificationPrefs>) => {
      client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      calls = []
      await start({ prefs })
      await pass(62_000)
      await cleanUp()
      vi.useFakeTimers()
      return calls.length
    }
    expect(await count({})).toBe(await count({ enabled: false }))
  })
})

describe('silence', () => {
  it('for the first load, system records, and while Live Mode is off', async () => {
    await start({ live: false })
    close('a', 'gate')
    await act(async () => { await client.invalidateQueries() })
    await refresh()
    expect(history()).toEqual([])
    // Turning Live Mode on starts from what is there now.
    close('b')
    await act(async () => useLiveModeStore.getState().setEnabled(true))
    await refresh()
    close('gate')
    await refresh()
    expect(history()).toEqual([])
  })

  it('for what was closed in this window', async () => {
    await start()
    await act(async () => { await commands.changeIssues(HARBOR, [seen('d')], { kind: 'close', reason: null, force: false }) })
    expect(issues[HARBOR].find(entry => entry.id === 'd')!.status).toBe('closed')
    close('a')
    await refresh()
    expect(toastText()).toEqual(['Title of aIssue finished in Berth reservations'])
  })

  it('for what several issues or an undo closed in this window, but not for what somebody else closed first', async () => {
    await start()
    const state = (id: string, status: string) => ({
      id, issue_type: 'task', status, priority: 2, assignee: null, labels: [], defer_until: null, close_reason: null, revision: status, updated_at: null,
    })
    await act(async () => { await commands.changeIssues(HARBOR, ['a', 'b', 'x'].map(seen), { kind: 'close', reason: null, force: false }) })
    await refresh()
    expect(toastText()).toEqual(['Title of xIssue finished'])
    // Taking back "close" leaves nothing noted, and taking back "reopen" closes the issue.
    await act(async () => { await commands.changeIssues(HARBOR, [seen('c')], { kind: 'status', status: 'closed' }) })
    await act(async () => { await commands.undoIssueChange(HARBOR, { kind: 'close', reason: null, force: false }, state('c', 'open'), state('c', 'closed')) })
    expect(ownActions.has(HARBOR, 'issue', 'c')).toBe(false)
    await act(async () => { await commands.undoIssueChange(HARBOR, { kind: 'status', status: 'open' }, state('d', 'closed'), state('d', 'open')) })
    await refresh()
    expect(history().flatMap(note => isToolNote(note) ? [] : note.items.map(item => item.id))).toEqual(['x'])
  })

  it('for another project, also after coming back', async () => {
    await start()
    close('x')
    await act(async () => useProjectStore.setState({ activeProject: TIDEPOOL }))
    await refresh()
    close('a')
    await act(async () => useProjectStore.setState({ activeProject: HARBOR }))
    await refresh()
    expect(toastText()).toEqual([])
    expect(useNotificationStore.getState().notes).toEqual({})
    close('b')
    await refresh()
    expect(history()).toHaveLength(1)
  })

  it('takes a message off the screen when the project changes, but keeps it in the history', async () => {
    await start()
    close('x')
    await refresh()
    await act(async () => useProjectStore.setState({ activeProject: TIDEPOOL }))
    await pass(200)
    expect(toastText()).toEqual([])
    expect(history()).toHaveLength(1)
    expect(bell()).toBe('Notifications')
  })

  it('for what is switched off in Settings', async () => {
    await start({ prefs: { issues: false } })
    close('x')
    plans = [plan('wind-warnings', 4, 4)]
    await refresh()
    expect(toastText()).toEqual(['Wind warningsPlan finished: all tasks are done'])
  })

  it('about plans when OpenSpec is switched off', async () => {
    await start()
    await act(async () => useModuleSettingsStore.getState().setEnableOpenSpec(false))
    await refresh()
    close('a')
    plans = [plan('wind-warnings', 4, 4)]
    await refresh()
    expect(toastText()).toEqual(['Title of aIssue finished'])
  })

  it('about issues when the project has no Beads', async () => {
    useProjectStore.setState({ capabilities: { has_beads: false, has_openspec: true, has_gas_city: false, has_gitnexus: false, has_git: false, detected_trackers: [] } })
    await start()
    close('a')
    plans = [plan('wind-warnings', 4, 4)]
    await refresh()
    expect(toastText()).toEqual(['Wind warningsPlan finished: all tasks are done'])
  })
})

describe('pauses', () => {
  it('sums up what happened while the window was hidden', async () => {
    await start()
    await refresh()
    await setVisibility('hidden')
    for (const id of ['a', 'b', 'c']) {
      close(id)
      // Journal events refresh the lists even while the window is hidden.
      await act(async () => { await client.invalidateQueries() })
      await pass(60_000)
    }
    expect(history()).toEqual([])
    await setVisibility('visible')
    await pass(1_000)
    expect(toastText()).toEqual(['3 issues finished in Berth reservationsWhile you were away: Title of a, Title of b and 1 more'])
    expect(history()).toHaveLength(1)
  })

  it('does not take a time without changes for a pause', async () => {
    revision = 1
    await start({ withPlans: false })
    calls.length = 0
    await pass(120_000)
    expect(calls).not.toContain('list_tasks')
    close('a')
    revision = 2
    await refresh()
    expect(history()).toMatchObject([{ away: false }])
  })

  it('tells about a list that was loaded while the window was hidden', async () => {
    revision = 1
    await start({ withPlans: false })
    await refresh()
    await setVisibility('hidden')
    close('a')
    revision = 2
    await act(async () => { await client.invalidateQueries() })
    await setVisibility('visible')
    await pass(1_000)
    expect(history()).toHaveLength(1)
  })

  it('sums up what happened while the project could not be read', async () => {
    await start({ withPlans: false })
    isOffline = true
    for (const id of ['a', 'b']) {
      close(id)
      await pass(60_000)
    }
    isOffline = false
    await refresh()
    expect(history()).toMatchObject([{ away: true, issues: 2 }])
  })
})

describe('the bell', () => {
  it('says that nothing arrives while Live Mode is off, and can turn it on', async () => {
    await start({ live: false })
    expect(bell()).toBe('Notifications, off while Live is off')
    await click(/^Notifications/)
    expect(document.body.textContent).toContain('Live is off, so nothing about finished work arrives.')
    await click('Turn on Live')
    expect(useLiveModeStore.getState().enabled).toBe(true)
    expect(document.body.textContent).toContain('Nothing new')
    expect(document.body.textContent).not.toContain('Live is off')
  })

  it('says when notifications are switched off', async () => {
    await start({ prefs: { enabled: false } })
    expect(bell()).toBe('Notifications, off')
    await click(/^Notifications/)
    expect(find('Open Settings')).toBeDefined()
  })

  it('marks messages as read when the list closes, and clears them on demand', async () => {
    await start()
    close('x')
    await refresh()
    await click(/^Notifications/)
    expect(document.body.textContent).toContain('Title of x (new)')
    await click(/^Notifications/)
    expect(bell()).toBe('Notifications')
    await click(/^Notifications/)
    await click('Clear')
    expect(document.body.textContent).toContain('Nothing new')
    expect(document.querySelector('[role=dialog]')!.contains(document.activeElement)).toBe(true)
    expect(history()).toEqual([])
  })
})
