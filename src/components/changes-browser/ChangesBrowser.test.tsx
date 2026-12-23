// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChangeInfo, ChangeProgress } from '../../bindings'
import { HashStateProvider } from '../../contexts/HashStateContext'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { useProjectStore } from '../../hooks/useProject'
import { cleanUp, click, find, mockBackend, render, wait } from '../../test/render'
import { ChangesBrowser } from './ChangesBrowser'

const PROJECT_A = '/projects/harbor'
const PROJECT_B = '/projects/tidepool'
const SSH_PROJECT = 'ssh://dev@example/srv/harbor'

function makeChange(overrides: Partial<ChangeInfo> = {}): ChangeInfo {
  return {
    name: 'add-berth-reservations',
    slug: 'add-berth-reservations',
    has_proposal: true,
    has_design: true,
    has_tasks: true,
    specs: ['reservations'],
    last_modified: '1734940800',
    is_archived: false,
    ...overrides,
  }
}

function renderBrowser(client: QueryClient) {
  return render(
    <QueryClientProvider client={client}>
      <HashStateProvider>
        <ChangesBrowser />
      </HashStateProvider>
    </QueryClientProvider>,
  )
}

describe('ChangesBrowser', () => {
  let client: QueryClient

  beforeEach(() => {
    useProjectStore.setState({
      activeProject: null,
      activeProjectId: null,
      workspaceContext: null,
      connecting: null,
    })
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  })

  afterEach(async () => {
    client.clear()
    await cleanUp()
  })

  it('loads changes with progress counts and updates them on project invalidation', async () => {
    let progress: ChangeProgress = { done: 2, total: 5 }
    mockBackend({
      handlers: {
        list_tasks: () => ({ tasks: [], next_cursor: null, total_count: 0 }),
        list_changes: () => [makeChange()],
        get_change_progress: () => progress,
        get_change_beads_progress: () => ({ epic_id: null, done: 0, total: 0 }),
        get_change_dependencies: () => ({ upstream: [], downstream: [] }),
      },
    })
    useProjectStore.setState({ activeProject: PROJECT_A })

    await renderBrowser(client)
    await wait(20)

    expect(document.body.textContent).toContain('add-berth-reservations')
    expect(document.body.textContent).toContain('2/5')
    expect(document.body.textContent).toContain('In progress')

    // Live Mode invalidation refreshes both changes and progress counts.
    progress = { done: 5, total: 5 }
    await act(async () => {
      await invalidateProjectData(client, PROJECT_A)
    })
    await wait(20)

    expect(document.body.textContent).toContain('5/5')
    expect(document.body.textContent).toContain('Complete')
  })

  it('shows empty and error states and recovers on Retry', async () => {
    let shouldFail = true
    mockBackend({
      handlers: {
        list_tasks: () => ({ tasks: [], next_cursor: null, total_count: 0 }),
        list_changes: () => {
          if (shouldFail) throw 'openspec folder missing'
          return []
        },
      },
    })
    useProjectStore.setState({ activeProject: PROJECT_A })

    await renderBrowser(client)
    await wait(20)

    expect(document.querySelector('[role="alert"]')?.textContent).toContain('openspec folder missing')

    shouldFail = false
    await click(find<HTMLButtonElement>('button', 'Retry'))
    await wait(20)

    expect(document.body.textContent).toContain('No OpenSpec changes found')
  })

  it('replaces changes and progress cleanly when switching projects', async () => {
    mockBackend({
      handlers: {
        list_tasks: () => ({ tasks: [], next_cursor: null, total_count: 0 }),
        list_changes: ({ projectPath }) =>
          projectPath === PROJECT_A
            ? [makeChange({ name: 'harbor-alpha', slug: 'harbor-alpha' })]
            : [makeChange({ name: 'tidepool-beta', slug: 'tidepool-beta' })],
        get_change_progress: ({ projectPath }) =>
          projectPath === PROJECT_A ? { done: 1, total: 4 } : { done: 3, total: 3 },
        get_change_beads_progress: () => ({ epic_id: null, done: 0, total: 0 }),
        get_change_dependencies: () => ({ upstream: [], downstream: [] }),
      },
    })
    useProjectStore.setState({ activeProject: PROJECT_A })

    await renderBrowser(client)
    await wait(20)

    expect(document.body.textContent).toContain('harbor-alpha')
    expect(document.body.textContent).toContain('1/4')

    await act(async () => {
      useProjectStore.setState({ activeProject: PROJECT_B })
    })
    await wait(20)

    expect(document.body.textContent).not.toContain('harbor-alpha')
    expect(document.body.textContent).toContain('tidepool-beta')
    expect(document.body.textContent).toContain('3/3')
  })

  it('refreshes both changes and progress counts when clicking Refresh changes on SSH projects', async () => {
    let progress: ChangeProgress = { done: 1, total: 4 }
    mockBackend({
      handlers: {
        list_tasks: () => ({ tasks: [], next_cursor: null, total_count: 0 }),
        list_changes: () => [makeChange()],
        get_change_progress: () => progress,
        get_change_beads_progress: () => ({ epic_id: null, done: 0, total: 0 }),
        get_change_dependencies: () => ({ upstream: [], downstream: [] }),
      },
    })
    useProjectStore.setState({ activeProject: SSH_PROJECT })

    await renderBrowser(client)
    await wait(20)

    expect(document.body.textContent).toContain('1/4')

    progress = { done: 4, total: 4 }
    await click(find<HTMLButtonElement>('button', 'Refresh changes'))
    await wait(20)

    expect(document.body.textContent).toContain('4/4')
    expect(document.body.textContent).toContain('Complete')
  })
})
