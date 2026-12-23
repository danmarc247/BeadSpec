// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HashStateProvider } from '../../contexts/HashStateContext'
import { useProjectStore } from '../../hooks/useProject'
import type { ChangeSummariesResponse, ChangeSummary } from '../../bindings'
import { ChangesBrowser } from './ChangesBrowser'
import { cleanUp, click, find, mockBackend, render, type, wait } from '../../test/render'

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
      has_tasks: true,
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

async function mountBrowser(response: ChangeSummariesResponse) {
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
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await render(
    <QueryClientProvider client={client}>
      <HashStateProvider>
        <ChangesBrowser />
      </HashStateProvider>
    </QueryClientProvider>,
  )
  await wait(20)
  return { calls, client }
}

afterEach(async () => {
  useProjectStore.setState({ activeProject: null, activeProjectId: null, workspaceContext: null })
  await cleanUp()
})

describe('ChangesBrowser virtualization and batched summaries', () => {
  it('mounts fewer than 30 cards for 1,000 changes and filters before virtualizing', async () => {
    const active = Array.from({ length: 600 }, (_, i) => makeSummary(i, false))
    const archived = Array.from({ length: 400 }, (_, i) => makeSummary(600 + i, true))
    const { calls } = await mountBrowser({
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

  it('shows explicit unknown state instead of not imported when Beads fails', async () => {
    await mountBrowser({
      revision: 0,
      beads_error: 'database locked',
      changes: [makeSummary(1, false, true)],
    })

    expect(document.body.textContent).toContain('Beads status unavailable: database locked')
    expect(document.body.textContent).toContain('beads unknown')
    expect(document.body.textContent).not.toContain('not imported')
  })
})
