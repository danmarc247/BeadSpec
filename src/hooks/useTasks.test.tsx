// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it } from 'vitest'
import { HashStateProvider } from '../contexts/HashStateContext'
import { SettingsProvider } from '../contexts/SettingsContext'
import { encodeHash, type AppHashState } from '../lib/hashState'
import { useModuleSettingsStore } from '../stores/moduleSettings'
import harbor from '../test/fixtures/harbor.json'
import { cleanUp, mockBackend, render } from '../test/render'
import { useProjectStore } from './useProject'
import { useTaskView } from './useTasks'

const PROJECT = '/projects/harbor'
type View = ReturnType<typeof useTaskView>

const views: View[] = []
function Reader({ at }: { at: number }) {
  views[at] = useTaskView()
  return null
}

async function show(state: Partial<AppHashState>, showGit: boolean) {
  const [first] = harbor.tasks
  mockBackend({
    handlers: {
      list_tasks: () => ({ tasks: harbor.tasks, total_count: harbor.tasks.length, revision: 1 }),
      list_ready_issues: () => [{ task: first, reason: 'no blocking dependencies', unblocked_by: [], unblocks: [] }],
      get_unseen_issues: () => ({ issues: [{ id: first.id }], visit: null }),
    },
  })
  useModuleSettingsStore.setState({ enableGitCodeViews: showGit } as never)
  useProjectStore.setState({ activeProject: PROJECT, capabilities: null })
  window.location.hash = encodeHash(state as AppHashState)
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsProvider><HashStateProvider><Reader at={0} /><Reader at={1} /></HashStateProvider></SettingsProvider>
    </QueryClientProvider>,
  )
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)) })
}

afterEach(cleanUp)

describe('the issues of the current view', () => {
  it.each([
    ['all', { view: 'all' }, true],
    ['all, without filters', { view: 'all', filters: {} }, true],
    ['all, without Git details', { view: 'all', filters: { priority: ['1'] } }, false],
    ['ready', { view: 'ready' }, true],
  ] as const)('are worked out once for all components: %s', async (_name, state, showGit) => {
    await show(state as Partial<AppHashState>, showGit)
    const [first, second] = views
    expect(first.projectTasks.length).toBeGreaterThan(0)
    expect(second.facets).toBe(first.facets)
  })
})
