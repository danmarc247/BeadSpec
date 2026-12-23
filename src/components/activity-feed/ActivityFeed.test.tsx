// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActivityEvent } from '../../bindings'
import { useProjectStore } from '../../hooks/useProject'
import { useViewFilterStore } from '../../stores/viewFilterStore'
import { cleanUp, click, find, mockBackend, render, type, wait } from '../../test/render'
import { ActivityFeed } from './ActivityFeed'

const events = (count: number): ActivityEvent[] => Array.from({ length: count }, (_, i) => ({
  id: `e${i}`, ts: new Date(Date.now() - i * 1000).toISOString(), kind: i % 4 === 0 ? 'bd.comment' : 'bd.update', source: 'bd',
  summary: `Issue harbor-${i}: changed`, detail: 'null', correlation_id: `harbor-${i}`,
}))

let asked: unknown[]
async function open(stored: ActivityEvent[]) {
  asked = []
  mockBackend({ handlers: { list_recent_events: ({ limit }) => { asked.push(limit); return stored.slice(0, Number(limit)) } } })
  await render(<QueryClientProvider client={new QueryClient()}><ActivityFeed /></QueryClientProvider>)
  await wait(20)
}
const text = () => document.body.textContent
const rows = () => document.querySelectorAll('[data-index]').length

beforeEach(() => {
  useProjectStore.setState({ activeProject: '/projects/harbor' })
  useViewFilterStore.setState({ projects: {} })
})
afterEach(cleanUp)

describe('ActivityFeed', () => {
  it('searches all loaded events, not only the visible rows', async () => {
    await open(events(600))
    expect(rows()).toBeLessThan(100)
    await type(find<HTMLInputElement>('input', 'Search events'), 'harbor-599')
    expect(rows()).toBe(1)
    expect(text()).toContain('1 of 600 events')
  })

  it('filters by kind', async () => {
    await open(events(8))
    await click(find('button', 'Event'))
    await click(find('[role=checkbox]', 'Comment, 2'))
    expect(rows()).toBe(2)
    // Rows use the same words as the filters.
    expect(document.querySelector('[data-index]')?.textContent).toContain('BeadsComment')
  })

  it('says so when the history is longer than what it loads', async () => {
    await open(events(1200))
    expect(asked).toEqual([1000])
    expect(text()).toContain('the newest 1,000 events')
    await type(find<HTMLInputElement>('input', 'Search events'), 'harbor-7')
    expect(text()).toContain('the newest 1,000 events')
    await cleanUp()
    await open(events(3))
    expect(text()).not.toContain('1,000')
  })

  it('shows the first matches after a search from further down the list', async () => {
    await open(events(600))
    const scrollTo = vi.spyOn(HTMLElement.prototype, 'scrollTo')
    const list = document.querySelector('[data-index]')!.parentElement!.parentElement!
    await act(async () => {
      list.scrollTop = 900
      list.dispatchEvent(new Event('scroll', { bubbles: true }))
    })
    find('button', 'Jump to latest')
    scrollTo.mockClear()
    await type(find<HTMLInputElement>('input', 'Search events'), 'harbor')
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 })
    // The virtual list notices the end of scrolling after 150 ms. Do not leave that to a later test.
    await wait(200)
  })

  it('tells hidden events from a project without events', async () => {
    await open(events(3))
    await type(find<HTMLInputElement>('input', 'Search events'), 'nothing like this')
    expect(text()).toContain('Nothing matches these filters')
    await cleanUp()
    await open([])
    expect(text()).toContain('No activity yet')
    expect(text()).not.toContain('Nothing matches')
  })
})
