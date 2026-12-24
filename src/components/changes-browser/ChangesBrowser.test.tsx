// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChangeInfo, ChangeSummariesResponse, ChangeSummary } from '../../bindings'
import { HashStateProvider } from '../../contexts/HashStateContext'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { useViewFilterStore } from '../../stores/viewFilterStore'
import { useProjectStore } from '../../hooks/useProject'
import { cleanUp, click, find, mockBackend, render, type, wait } from '../../test/render'
import { ChangesBrowser } from './ChangesBrowser'

const PROJECT_A = '/projects/harbor'
const PROJECT_B = '/projects/tidepool'
const SSH_PROJECT = 'ssh://dev@example/srv/harbor'
const WSL_PROJECT = 'wsl://Ubuntu/home/dev/harbor'

function makeChange(overrides: Partial<ChangeInfo> = {}): ChangeInfo {
  return {
    name: 'add-berth-reservations',
    slug: 'add-berth-reservations',
    has_proposal: true,
    has_design: true,
    has_tasks: true, task_files: ['tasks.md'],
    specs: ['reservations'],
    last_modified: '1734940800',
    is_archived: false,
    ...overrides,
  }
}

function makeSummary(index: number, archived = false, beadsUnknown = false): ChangeSummary {
  const slug = `change-${String(index).padStart(4, '0')}`
  const name = archived ? `2026-10-01-${slug}` : slug
  return {
    info: {
      name,
      slug,
      is_archived: archived,
      has_proposal: true,
      has_design: true,
      has_tasks: true, task_files: ['tasks.md'],
      last_modified: String(Math.floor(Date.now() / 1000) - index * 60),
      specs: [`spec-${index % 10}`],
    },
    tasks: { state: 'counted', done: index % 5, total: 5 },
    beads: beadsUnknown
      ? { state: 'unknown', error: 'database locked' }
      : {
          state: 'imported',
          done: index % 5,
          total: 5,
          epic_id: `T-e${index}`,
          upstream: [],
          downstream: [],
        },
  }
}

function makeSummaryForChange(
  infoOverrides: Partial<ChangeInfo>,
  done: number,
  total: number,
): ChangeSummary {
  return {
    info: makeChange(infoOverrides),
    tasks: { state: 'counted', done, total },
    beads: { state: 'not_imported' },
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

async function mountBrowser(client: QueryClient, response: ChangeSummariesResponse) {
  const calls: string[] = []
  mockBackend({
    handlers: {
      list_change_summaries: () => {
        calls.push('list_change_summaries')
        return response
      },
      list_tasks: () => {
        calls.push('list_tasks')
        return { tasks: [], total_count: 0, revision: response.revision }
      },
    },
  })
  useProjectStore.setState({ activeProject: '/demo/project', activeProjectId: 'demo', workspaceContext: null })
  await renderBrowser(client)
  await wait(20)
  return { calls }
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
    useViewFilterStore.setState({ projects: {} })
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  })

  afterEach(async () => {
    client.clear()
    useProjectStore.setState({ activeProject: null, activeProjectId: null, workspaceContext: null })
    await cleanUp()
  })

  it('mounts fewer than 30 cards for 1,000 changes and filters before virtualizing', async () => {
    const active = Array.from({ length: 600 }, (_, i) => makeSummary(i, false))
    const archived = Array.from({ length: 400 }, (_, i) => makeSummary(600 + i, true))
    const { calls } = await mountBrowser(client, {
      revision: 7,
      beads_error: null,
      changes: [...active, ...archived],
    })

    // Only one batched summary call — never per-card progress/dependency calls.
    expect(calls.filter(c => c === 'list_change_summaries')).toHaveLength(1)

    // Virtualized window mounts far fewer than 600 cards.
    const mountedCards = document.querySelectorAll('[data-testid="change-card"]')
    expect(mountedCards.length).toBeGreaterThan(0)
    expect(mountedCards.length).toBeLessThan(30)

    // Search filters all 600 active items before virtualizing, finding item #599.
    const search = document.querySelector<HTMLInputElement>('input[placeholder="Search changes…"]')!
    await type(search, 'change-0599')
    await wait(20)
    const filteredCards = document.querySelectorAll('[data-testid="change-card"]')
    expect(filteredCards.length).toBe(1)
    expect(document.body.textContent).toContain('change-0599')

    // Clearing search and switching to Archived tab shows virtualized archived cards.
    await type(search, '')
    await wait(20)
    await click(find('button[role="tab"]', /^Archived \(400\)$/))
    await wait(20)
    const archivedCards = document.querySelectorAll('[data-testid="change-card"]')
    expect(archivedCards.length).toBeGreaterThan(0)
    expect(archivedCards.length).toBeLessThan(30)
  })

  it('shares the search between both tabs, filters by status and says when nothing matches', async () => {
    const change = (slug: string, done: number, is_archived = false) => makeSummaryForChange({ name: slug, slug, is_archived }, done, 4)
    await mountBrowser(client, {
      revision: 1, beads_error: null,
      changes: [change('berth-plan', 0), change('tide-import', 2), change('berth-email', 2), change('berth-table', 4, true), change('login', 4, true)],
    })
    const cards = () => [...document.querySelectorAll('[data-testid="change-card"]')].length
    const tab = (name: RegExp) => find('button[role="tab"]', name)

    await type(document.querySelector<HTMLInputElement>('input[aria-label="Search changes"]')!, 'berth')
    await wait(20)
    expect(cards()).toBe(2)
    expect(tab(/^Active \(2\)$/)).toBeTruthy()
    await click(tab(/^Archived \(1\)$/))
    await wait(20)
    expect(cards()).toBe(1)
    expect(document.querySelector<HTMLInputElement>('input[aria-label="Search changes"]')!.value).toBe('berth')
    await click(find('button', 'Clear all'))
    await wait(20)
    await click(tab(/^Active \(3\)$/))
    await wait(20)

    await click(find('button', 'Status'))
    await wait(20)
    await click(document.querySelector<HTMLElement>('[role=checkbox][aria-label="In progress, 2"]')!)
    await wait(20)
    expect(cards()).toBe(2)
    expect(document.body.textContent).toContain('2 of 3 changes')
    await type(document.querySelector<HTMLInputElement>('input[aria-label="Search changes"]')!, 'login')
    await wait(20)
    expect(document.body.textContent).toContain('Nothing matches these filters')
    expect(tab(/^Archived \(1\)$/)).toBeTruthy()
  })

  it('shows explicit unknown state instead of not imported when Beads fails', async () => {
    await mountBrowser(client, {
      revision: 0,
      beads_error: 'database locked',
      changes: [makeSummary(1, false, true)],
    })

    expect(document.body.textContent).toContain('Beads status unavailable: database locked')
    expect(document.body.textContent).toContain('beads unknown')
    expect(document.body.textContent).not.toContain('not imported')
  })

  it('loads changes with progress counts and updates them on project invalidation', async () => {
    let done = 2
    mockBackend({
      handlers: {
        list_tasks: () => ({ tasks: [], total_count: 0, revision: 1 }),
        list_change_summaries: () => ({
          revision: done,
          beads_error: null,
          changes: [makeSummaryForChange({}, done, 5)],
        }),
      },
    })
    useProjectStore.setState({ activeProject: PROJECT_A })

    await renderBrowser(client)
    await wait(20)

    expect(document.body.textContent).toContain('add-berth-reservations')
    expect(document.body.textContent).toContain('2/5')
    expect(document.body.textContent).toContain('In progress')

    // Live Mode invalidation refreshes batched change summaries and progress counts.
    done = 5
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
        list_tasks: () => ({ tasks: [], total_count: 0, revision: 1 }),
        list_change_summaries: () => {
          if (shouldFail) throw 'openspec folder missing'
          return { revision: 1, beads_error: null, changes: [] }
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
        list_tasks: () => ({ tasks: [], total_count: 0, revision: 1 }),
        list_change_summaries: ({ projectPath }) =>
          projectPath === PROJECT_A
            ? {
                revision: 1,
                beads_error: null,
                changes: [makeSummaryForChange({ name: 'harbor-alpha', slug: 'harbor-alpha' }, 1, 4)],
              }
            : {
                revision: 2,
                beads_error: null,
                changes: [makeSummaryForChange({ name: 'tidepool-beta', slug: 'tidepool-beta' }, 3, 3)],
              },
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

  it.each([SSH_PROJECT, WSL_PROJECT])(
    'refreshes change summaries when clicking Refresh changes on %s',
    async (remoteProject) => {
      let done = 1
      mockBackend({
        handlers: {
          list_tasks: () => ({ tasks: [], total_count: 0, revision: 1 }),
          list_change_summaries: () => ({
            revision: done,
            beads_error: null,
            changes: [makeSummaryForChange({}, done, 4)],
          }),
        },
      })
      useProjectStore.setState({ activeProject: remoteProject })

      await renderBrowser(client)
      await wait(20)

      expect(document.body.textContent).toContain('1/4')

      done = 4
      await click(find<HTMLButtonElement>('button', 'Refresh changes'))
      await wait(20)

      expect(document.body.textContent).toContain('4/4')
      expect(document.body.textContent).toContain('Complete')
    },
  )
})
