// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { HashStateProvider, useAppState } from '../contexts/HashStateContext'
import { DEFAULT_FILTERS, encodeHash, type AppHashState } from '../lib/hashState'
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
  window.location.hash = ''
})

it('takes nothing of the last project along: no open change, tracker entry or memory namespace', async () => {
  const before: Required<AppHashState> = {
    view: 'changes', processId: 'p', symbolId: 's', memoryNamespace: 'notes',
    impactSymbol: 'i', filters: { search: 'dock' }, groupBy: 'field:status', healthTab: 'reviews',
    openspec: { change: 'add-berths' }, gasCity: '/city', gasCityPack: 'gastown', gasCityTab: 'agents', trackerRow: 'bead:hb-1',
    workspaceScope: 'off', systemItems: 'on', workflowSteps: 'separate', changedOnly: 'on',
  }
  window.location.hash = encodeHash(before)
  useProjectStore.setState({ activeProject: '/home/dev/code/harbor' })
  await render(<HashStateProvider><Probe /></HashStateProvider>)
  expect(state.openspec).toEqual({ change: 'add-berths' })

  await act(async () => { await switchProject('/home/dev/code/other') })

  const left = Object.fromEntries(Object.entries(state).filter(([, value]) => value !== undefined))
  expect(left).toEqual({ filters: DEFAULT_FILTERS, groupBy: null })
})
