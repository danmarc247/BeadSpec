// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineFilters, toggleChoice, withDateRange, withSearch } from '../lib/view-filters'
import { cleanUp, mockBackend, render, unmount, wait } from '../test/render'
import type { ViewFiltersHandle } from './useViewFilters'

interface Berth { name: string; area: string; booked: string | null }

const BERTHS: Berth[] = [
  { name: 'Pier 1', area: 'north', booked: null },
  { name: 'Pier 2', area: 'south', booked: null },
]
const definition = defineFilters<Berth>({
  noun: ['berth', 'berths'],
  text: berth => [berth.name],
  filters: [
    { kind: 'choice', id: 'area', label: 'Area', value: berth => berth.area },
    { kind: 'date', id: 'booked', label: 'Booked', presets: ['hour'], value: berth => berth.booked },
  ],
})
const SAVE_DELAY = 300

/** The app after a start: modules, and with them all state in memory, are new. */
async function startApp(project = '/projects/harbor') {
  await unmount()
  vi.resetModules()
  const { useViewFilters } = await import('./useViewFilters')
  const { useProjectStore } = await import('./useProject')
  const latest = {} as { view: ViewFiltersHandle<Berth> }
  function View({ id, rows }: { id: string; rows: Berth[] }) {
    latest.view = useViewFilters(id, definition, rows)
    return null
  }
  const open = (id: string, rows = BERTHS) => render(<View id={id} rows={rows} />)
  const switchTo = (path: string) => act(async () => { useProjectStore.setState({ activeProject: path }) })
  await switchTo(project)
  await open('berths')
  await wait()
  return { latest, open, switchTo, change: (change: Parameters<ViewFiltersHandle<Berth>['update']>[0]) => act(async () => latest.view.update(change)) }
}

let stored: Record<string, unknown>
beforeEach(() => { stored = mockBackend() })
afterEach(cleanUp)

describe('useViewFilters', () => {
  it('filters the rows and says how many there are', async () => {
    const { latest, change } = await startApp()
    expect(latest.view.rows).toEqual(BERTHS)
    await change(state => withSearch(state, '2'))
    expect(latest.view).toMatchObject({ rows: [BERTHS[1]], total: 2, isFiltered: true })
    await wait(SAVE_DELAY)
  })

  it('remembers the filters after a restart', async () => {
    const { change } = await startApp()
    await change(state => toggleChoice(state, definition, 'area', 'north'))
    await wait(SAVE_DELAY)

    const { latest } = await startApp()
    expect(latest.view.state.choices).toEqual({ area: ['north'] })
    expect(latest.view.rows).toEqual([BERTHS[0]])
  })

  it('hands a change to the desktop side at once, because closing the window stops the timer', async () => {
    const save = vi.fn()
    stored = mockBackend({ handlers: { 'plugin:store|save': save } })
    const { change } = await startApp()
    await change(state => withSearch(state, 'pier'))
    await change(state => withSearch(state, 'pier 2'))
    await wait()
    expect(stored.viewFilters).toEqual({ '/projects/harbor': { berths: { search: 'pier 2' } } })
    expect(save).not.toHaveBeenCalled()
    await wait(SAVE_DELAY)
    expect(save).toHaveBeenCalledOnce()
  })

  it('keeps projects and views apart, in memory and when saved', async () => {
    const app = await startApp('/projects/harbor')
    await app.change(state => withSearch(state, 'pier 1'))

    await app.switchTo('/projects/tidepool')
    expect(app.latest.view.state.search).toBe('')
    await app.change(state => withSearch(state, 'crab'))
    await app.open('events')
    expect(app.latest.view.state.search).toBe('')
    await wait(SAVE_DELAY)

    const restarted = await startApp('/projects/harbor')
    expect(restarted.latest.view.state.search).toBe('pier 1')
    await restarted.switchTo('/projects/tidepool')
    expect(restarted.latest.view.state.search).toBe('crab')
  })

  it('applies quick changes on top of each other', async () => {
    const { latest } = await startApp()
    await act(async () => {
      latest.view.update(state => toggleChoice(state, definition, 'area', 'north'))
      latest.view.update(state => toggleChoice(state, definition, 'area', 'south'))
    })
    expect(latest.view.state.choices.area).toEqual(['north', 'south'])
    await wait(SAVE_DELAY)
  })

  it('keeps a change made before the saved filters arrived, and the rest of the file', async () => {
    let deliver = () => {}
    stored = mockBackend({
      handlers: {
        'plugin:store|get': () => new Promise(resolve => {
          deliver = () => resolve([{ '/projects/harbor': { berths: { search: 'old' }, events: { search: 'kept' } } }, true])
        }),
      },
    })
    const { latest, change, open } = await startApp()
    await change(state => withSearch(state, 'new'))
    deliver()
    await wait(SAVE_DELAY)

    expect(latest.view.state.search).toBe('new')
    await open('events')
    expect(latest.view.state.search).toBe('kept')
    expect(stored.viewFilters).toEqual({ '/projects/harbor': { berths: { search: 'new' }, events: { search: 'kept' } } })
  })

  it.each([
    ['damaged data', { '/projects/harbor': 'x' }],
    ['a damaged view', { '/projects/harbor': { berths: [1] } }],
    ['another shape', ['x']],
  ])('starts without filters on %s', async (_name, viewFilters) => {
    stored = mockBackend({ stored: { viewFilters } })
    const { latest, change } = await startApp()
    expect(latest.view.rows).toEqual(BERTHS)
    await change(state => withSearch(state, '2'))
    expect(latest.view.rows).toEqual([BERTHS[1]])
    await wait(SAVE_DELAY)
    expect(stored.viewFilters).toEqual({ '/projects/harbor': { berths: { search: '2' } } })
  })

  it('still filters when the file cannot be read, and does not overwrite it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const set = vi.fn()
    mockBackend({ handlers: { 'plugin:store|get': () => { throw 'disk error' }, 'plugin:store|set': set } })
    const { latest, change } = await startApp()
    await change(state => withSearch(state, '2'))
    await wait(SAVE_DELAY)

    expect(latest.view.rows).toEqual([BERTHS[1]])
    expect(set).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('moves a relative date range along with the clock', async () => {
    const { latest, open, change } = await startApp()
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(2026, 10, 5, 14, 0) })
    await open('berths', [{ ...BERTHS[0], booked: new Date(2026, 10, 5, 13, 1, 30).toISOString() }])
    await change(state => withDateRange(state, 'booked', { preset: 'hour' }))
    expect(latest.view.rows).toHaveLength(1)
    await act(async () => { vi.advanceTimersByTime(2 * 60_000) })
    expect(latest.view.rows).toHaveLength(0)
  })
})
