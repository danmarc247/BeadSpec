// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../../hooks/useProject'
import { useViewFilters } from '../../hooks/useViewFilters'
import { defineFilters } from '../../lib/view-filters'
import { useViewFilterStore } from '../../stores/viewFilterStore'
import { cleanUp, click, find, findAll, mockBackend, press, render, type, wait } from '../../test/render'
import { NoMatches } from './NoMatches'
import { ViewFilterBar } from './ViewFilterBar'

interface Berth { name: string; area: string; size: string; covered: boolean; booked: string }

const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 24 * 3_600_000).toISOString()
const BERTHS: Berth[] = [
  { name: 'Pier 1', area: 'north', size: 'small', covered: true, booked: at(0) },
  { name: 'Pier 2', area: 'south', size: 'large', covered: false, booked: at(3) },
  { name: 'Pier 3', area: 'south', size: 'large', covered: false, booked: at(60) },
]

const definition = defineFilters<Berth>({
  noun: ['berth', 'berths'],
  text: berth => [berth.name],
  filters: [
    { kind: 'choice', id: 'area', label: 'Area', value: berth => berth.area },
    { kind: 'choice', id: 'size', label: 'Size', single: true, value: berth => berth.size },
    { kind: 'yes-no', id: 'covered', label: 'Roof', yes: 'Covered', no: 'Open air', value: berth => berth.covered },
    { kind: 'date', id: 'booked', label: 'Booked', presets: ['7d'], value: berth => berth.booked },
  ],
  sorts: [
    { id: 'name', label: 'Name', by: berth => berth.name },
    { id: 'reverse', label: 'Name, Z to A', by: berth => berth.name, descending: true },
  ],
})

function BerthView({ berths, filters = definition }: { berths: Berth[]; filters?: typeof definition }) {
  const view = useViewFilters('berths', filters, berths)
  return (
    <>
      <ViewFilterBar view={view} />
      {view.rows.length === 0 ? <NoMatches view={view} /> : (
        <ul>{view.rows.map(berth => <li key={berth.name} data-row>{berth.name}</li>)}</ul>
      )}
    </>
  )
}

const listed = () => [...document.querySelectorAll('[data-row]')].map(item => item.textContent)
const search = () => find<HTMLInputElement>('input', 'Search berths')
const options = () => [...document.querySelectorAll('[role=checkbox], [role=radio]')].map(option => option.textContent)
const checked = () => [...document.querySelectorAll('[aria-checked=true]')].map(option => option.textContent)
const status = () => document.querySelector('[role=status]')?.textContent
const focused = () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent

beforeEach(() => {
  mockBackend()
  useProjectStore.setState({ activeProject: '/projects/harbor' })
  useViewFilterStore.setState({ projects: {} })
})
afterEach(cleanUp)

describe('ViewFilterBar', () => {
  it('searches while typing and clears the text with Escape', async () => {
    await render(<BerthView berths={BERTHS} />)
    await type(search(), 'pier 3')
    expect(listed()).toEqual(['Pier 3'])

    await act(async () => search().focus())
    await press('Escape')
    expect(search().value).toBe('')
    expect(listed()).toHaveLength(3)
  })

  it('selects several values, with counts that ignore the other filters', async () => {
    await render(<BerthView berths={BERTHS} />)
    await type(search(), 'pier 1')
    await click(find('button', 'Area'))
    expect(options()).toEqual(['north1', 'south2'])

    await click(find('[role=checkbox]', /^north/))
    await click(find('[role=checkbox]', /^south/))
    expect(checked()).toEqual(['north1', 'south2'])
    expect(find('button', 'Area, 2 selected')).toBeTruthy()
  })

  it('selects one value of a single choice, or any', async () => {
    await render(<BerthView berths={BERTHS} />)
    await click(find('button', 'Size'))
    expect(checked()).toEqual(['Any'])
    await click(find('[role=radio]', /^large/))
    expect(listed()).toEqual(['Pier 2', 'Pier 3'])

    await click(find('button', 'Size, 1 selected'))
    await click(find('[role=radio]', 'Any'))
    expect(listed()).toHaveLength(3)
  })

  it('offers yes and no in the words of the view', async () => {
    await render(<BerthView berths={BERTHS} />)
    await click(find('button', 'Roof'))
    expect(options()).toEqual(['Any', 'Covered1', 'Open air2'])
    await click(find('[role=radio]', /^Open air/))
    expect(listed()).toEqual(['Pier 2', 'Pier 3'])
  })

  it('filters by a quick range or by days', async () => {
    await render(<BerthView berths={BERTHS} />)
    await click(find('button', 'Booked'))
    await click(find('[role=radio]', /^Last 7 days/))
    expect(listed()).toEqual(['Pier 1', 'Pier 2'])

    await click(find('button', 'Booked, 1 selected'))
    await type(find<HTMLInputElement>('input', 'To'), '2020-01-01')
    expect(listed()).toEqual([])
    expect(find('button', 'Remove filter Booked: Until Jan 1, 2020')).toBeTruthy()
    await type(find<HTMLInputElement>('input', 'To'), '')
    expect(listed()).toHaveLength(3)
  })

  it('sorts, which is not a filter', async () => {
    await render(<BerthView berths={BERTHS} />)
    await click(find('button', 'Sort: Name'))
    await click(find('[role=radio]', 'Name, Z to A'))
    expect(listed()).toEqual(['Pier 3', 'Pier 2', 'Pier 1'])
    expect(findAll('button', 'Clear all')).toHaveLength(0)
  })

  it('shows the active filters as chips that can be removed one by one or together', async () => {
    await render(<BerthView berths={BERTHS} />)
    await click(find('button', 'Area'))
    await click(find('[role=checkbox]', /^south/))
    await click(find('[role=checkbox]', /^north/))
    await click(find('button', 'Remove filter Area: south'))
    expect(listed()).toEqual(['Pier 1'])
    expect(focused()).toBe('Remove filter Area: north')

    await type(search(), 'pier')
    await click(find('button', 'Clear all'))
    expect(listed()).toHaveLength(3)
    expect(findAll('button', /^Remove filter/)).toHaveLength(0)
    expect(search().value).toBe('')
    expect(focused()).toBe('Search berths')
  })

  it('moves the focus to the search box when the last chip goes', async () => {
    await render(<BerthView berths={BERTHS} />)
    await click(find('button', 'Area'))
    await click(find('[role=checkbox]', /^south/))
    await click(find('button', 'Remove filter Area: south'))
    expect(focused()).toBe('Search berths')
  })

  it('can be used with the arrow keys and closes with Escape', async () => {
    await render(<BerthView berths={BERTHS} />)
    await click(find('button', 'Area'))
    expect(focused()).toBe('north, 1')
    await press('ArrowDown')
    expect(focused()).toBe('south, 2')
    await press('ArrowDown')
    expect(focused()).toBe('north, 1')
    await press('End')
    expect(focused()).toBe('south, 2')
    // Only one option is in the Tab order, so Tab leaves the list.
    expect(document.querySelectorAll('[role=checkbox][tabindex="0"]')).toHaveLength(1)

    await press('Escape')
    await wait()
    expect(options()).toEqual([])
    expect(focused()).toBe('Area')
  })

  it('has a search box in long menus and says what it leaves out', async () => {
    const berths = Array.from({ length: 250 }, (_, i) => ({ ...BERTHS[0], name: `Pier ${i}`, area: `area ${i}` }))
    await render(<BerthView berths={berths} />)
    await click(find('button', 'Area'))
    expect(options()).toHaveLength(100)
    expect(document.body.textContent).toContain('150 more. Type to find them.')

    const find_ = find<HTMLInputElement>('input', 'Find in Area')
    await type(find_, 'AREA 249')
    expect(options()).toEqual(['area 2491'])
    await act(async () => find_.focus())
    await press('ArrowDown')
    expect(focused()).toBe('area 249, 1')

    await type(find_, 'nowhere')
    expect(document.body.textContent).toContain('No match')
  })

  it('leaves out menus that cannot narrow the list, unless they are active', async () => {
    const north = BERTHS.slice(0, 1)
    await render(<BerthView berths={north} />)
    expect(findAll('button', /^(Area|Size|Roof)/)).toHaveLength(0)

    await act(async () => useViewFilterStore.setState({
      projects: { '/projects/harbor': { berths: { choices: { area: ['north'] } } } },
    }))
    expect(find('button', 'Area, 1 selected')).toBeTruthy()
  })

  it('offers the only value in the data when other rows have none', async () => {
    const areas = (...values: Array<string | null>) => values.map((area, i) => ({ ...BERTHS[0], name: `Pier ${i}`, area: area as string }))
    await render(<BerthView berths={areas('north', null)} />)
    await click(find('button', 'Area'))
    await click(find('[role=checkbox]', 'north, 1'))
    expect(listed()).toEqual(['Pier 0'])
  })

  it('leaves out a menu whose values are all in every row', async () => {
    const both = defineFilters<Berth>({ ...definition, filters: [{ kind: 'choice', id: 'area', label: 'Area', value: () => ['north', 'south'] }] })
    await render(<BerthView berths={BERTHS} filters={both} />)
    expect(findAll('button', 'Area')).toHaveLength(0)
  })

  it('moves the focus to the search box when a menu is no longer needed', async () => {
    useViewFilterStore.setState({ projects: { '/projects/harbor': { berths: { choices: { size: ['small'] } } } } })
    await render(<BerthView berths={BERTHS.slice(0, 1)} />)
    await click(find('button', 'Size, 1 selected'))
    await click(find('[role=radio]', 'Any'))
    await wait()
    expect(findAll('button', /^Size/)).toHaveLength(0)
    expect(focused()).toBe('Search berths')
  })

  it('shows nothing when there is nothing to filter', async () => {
    await render(<BerthView berths={[]} />)
    expect(document.querySelector('input')).toBeNull()
  })
})

describe('number of matches', () => {
  it('shows matches out of the total', async () => {
    await render(<BerthView berths={BERTHS} />)
    expect(document.body.textContent).toContain('3 berths')
    await type(search(), 'pier')
    expect(document.body.textContent).toContain('3 of 3 berths')
    await type(search(), '2')
    expect(document.body.textContent).toContain('1 of 3 berths')
    await render(<BerthView berths={BERTHS.slice(0, 1)} />)
    expect(document.body.textContent).toContain('0 of 1 berth')
  })

  it('is announced after typing stops, and not when only the data changes', async () => {
    await render(<BerthView berths={BERTHS} />)
    await wait(600)
    expect(status()).toBe('')

    await type(search(), 'p')
    await type(search(), 'pier 2')
    expect(status()).toBe('')
    await wait(600)
    expect(status()).toBe('1 of 3 berths')

    await render(<BerthView berths={[...BERTHS, { ...BERTHS[0], name: 'Pier 20' }]} />)
    await wait(600)
    expect(status()).toBe('1 of 3 berths')
  })
})

describe('NoMatches', () => {
  it('says that filters hide the rows and clears them', async () => {
    await render(<BerthView berths={BERTHS} />)
    await type(search(), 'crane')
    expect(document.body.textContent).toContain('Nothing matches these filters')
    await click(find('button', 'Clear filters'))
    expect(listed()).toHaveLength(3)
    expect(focused()).toBe('Search berths')
  })
})
