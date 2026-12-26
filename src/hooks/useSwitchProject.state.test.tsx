// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HashStateProvider, useAppState } from '../contexts/HashStateContext'
import { inTurn } from '../lib/changeRunner'
import { DEFAULT_FILTERS, encodeHash, type AppHashState } from '../lib/hashState'
import { draftKey, startDraft, editDraft, useFieldDrafts } from '../stores/fieldDrafts'
import { cleanUp, mockBackend, render } from '../test/render'
import { useProjectStore } from './useProject'
import { useSwitchProject } from './useSwitchProject'

let state: AppHashState = {}
let switchProject: ReturnType<typeof useSwitchProject>

function Probe() {
  state = useAppState().state
  switchProject = useSwitchProject()
  return null
}

beforeEach(() => {
  // What is not mocked fails, as the workspace details of a project without Beads do.
  mockBackend({ handlers: {
    connect_project: ({ projectPath }) => ({ project_path: projectPath, project_id: 'p-2' }),
    disconnect_project: () => null,
  } })
})

afterEach(async () => {
  await cleanUp()
  useProjectStore.setState({ activeProject: null })
  useFieldDrafts.setState({ drafts: {}, justSaved: null })
  window.location.hash = ''
})

it('takes nothing of the last project along: no open change, tracker entry or memory namespace', async () => {
  const before: Required<AppHashState> = {
    view: 'changes', processId: 'p', symbolId: 's', memoryNamespace: 'notes',
    impactSymbol: 'i', filters: { search: 'dock' }, groupBy: 'field:status', healthTab: 'reviews',
    openspec: { change: 'add-berths' }, gasCity: '/city', gasCityPack: 'gastown', gasCityTab: 'agents', trackerRow: 'bead:hb-1',
    workspaceScope: 'off', systemItems: 'on', workflowSteps: 'separate', changedOnly: 'on', sessions: { text: 'berth' },
  }
  window.location.hash = encodeHash(before)
  useProjectStore.setState({ activeProject: '/home/dev/code/harbor' })
  await render(<HashStateProvider><Probe /></HashStateProvider>)
  expect(state.openspec).toEqual({ change: 'add-berths' })

  await act(async () => { await switchProject('/home/dev/code/other') })

  const left = Object.fromEntries(Object.entries(state).filter(([, value]) => value !== undefined))
  expect(left).toEqual({ filters: DEFAULT_FILTERS, groupBy: null })
})

it('names the live issue in the unsaved draft warning and skips drafts for deleted issues', async () => {
  const project = '/home/dev/code/harbor'
  const client = new QueryClient()
  client.setQueryData(['tasks', project], {
    tasks: [
      { id: 'harbor-4fd', title: 'Refund bank fee', status: 'open', priority: 1, task_type: 'task', assignee: null, due_at: null, labels: [], worker_provenance: null, is_system: false, run_id: null, created_at: '', updated_at: '' },
    ],
    total_count: 1,
    revision: 1,
  })
  useProjectStore.setState({ activeProject: project })

  // One live draft + one stale draft for a deleted issue.
  const liveKey = draftKey(project, 'harbor-4fd', 'description')
  startDraft(liveKey, 'old')
  editDraft(liveKey, 'edited')
  const deletedKey = draftKey(project, 'harbor-deleted', 'description')
  startDraft(deletedKey, 'old')
  editDraft(deletedKey, 'stale')

  const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await render(
    <QueryClientProvider client={client}>
      <HashStateProvider><Probe /></HashStateProvider>
    </QueryClientProvider>,
    { parts: false },
  )

  const switched = await act(async () => switchProject('/home/dev/code/other'))
  expect(switched).toBeNull()
  expect(confirmSpy).toHaveBeenCalledTimes(1)
  expect(confirmSpy.mock.calls[0][0]).toContain('harbor-4fd (Refund bank fee)')
  expect(confirmSpy.mock.calls[0][0]).not.toContain('harbor-deleted')

  // Removing the live draft leaves only the deleted issue's draft, so switching no longer warns.
  useFieldDrafts.setState(({ drafts }) => {
    const { [liveKey]: _removed, ...rest } = drafts
    return { drafts: rest }
  })
  confirmSpy.mockClear()
  const switchedAfter = await act(async () => switchProject('/home/dev/code/other'))
  expect(switchedAfter).not.toBeNull()
  expect(confirmSpy).not.toHaveBeenCalled()
  confirmSpy.mockRestore()
})

it('keeps the new connection of a project that is opened again while its last change ends', async () => {
  const harbor = '/home/dev/code/harbor'
  const disconnected: unknown[] = []
  let endContext = () => {}
  let contextIsAsked = false
  mockBackend({ handlers: {
    // The connection is there before the rest of what the window needs to know.
    connect_project: ({ projectPath }) => ({ project_path: harbor === projectPath || projectPath === '/link/harbor' ? harbor : projectPath, project_id: 'p' }),
    get_workspace_context: ({ projectPath }) => projectPath === '/link/harbor'
      ? new Promise(resolve => { contextIsAsked = true; endContext = () => { resolve(null) } })
      : null,
    disconnect_project: ({ projectPath }) => { disconnected.push(projectPath); return null },
  } })
  useProjectStore.setState({ activeProject: harbor })
  await render(<HashStateProvider><Probe /></HashStateProvider>)
  let endChange = () => {}
  const change = inTurn(harbor, () => new Promise<void>(resolve => { endChange = resolve }))
  await act(async () => { await switchProject('/home/dev/code/other') })
  expect(disconnected).toEqual([])

  // Back by another path to the same folder, and the change ends before everything is loaded.
  let back: Promise<unknown> = Promise.resolve()
  await act(async () => { back = switchProject('/link/harbor') })
  await vi.waitFor(() => { expect(contextIsAsked).toBe(true) })
  await act(async () => { endChange(); await change; await new Promise(resolve => { setTimeout(resolve, 20) }) })
  expect(disconnected).toEqual([])
  await act(async () => { endContext(); await back })
  await vi.waitFor(() => { expect(disconnected).toEqual(['/home/dev/code/other']) })
  expect(useProjectStore.getState().activeProject).toBe(harbor)
})

it('closes the project that was left when the next one opens after its last change', async () => {
  const disconnected: unknown[] = []
  mockBackend({ handlers: {
    connect_project: ({ projectPath }) => ({ project_path: projectPath, project_id: 'p' }),
    disconnect_project: ({ projectPath }) => { disconnected.push(projectPath); return null },
  } })
  useProjectStore.setState({ activeProject: '/a' })
  await render(<HashStateProvider><Probe /></HashStateProvider>)
  let endChange = () => {}
  const change = inTurn('/a', () => new Promise<void>(resolve => { endChange = resolve }))
  await act(async () => { await switchProject('/b') })
  await act(async () => { const next = switchProject('/c'); endChange(); await change; await next })
  await vi.waitFor(() => { expect(disconnected.sort()).toEqual(['/a', '/b']) })
})
