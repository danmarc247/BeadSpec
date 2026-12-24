import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_STATE, activeFilters, clearAll, clearFilter, createRowIndex, defineFilters, isFiltered, parseFilterState,
  serializeFilterState, startState, withDateRange, withSearch, withSort, withYesNo, toggleChoice,
  type FilterState,
} from '.'

interface Berth {
  name: string
  notes?: string | null
  area: string | null
  tags: string[]
  covered: boolean
  length: number | null
  booked: string | number | null
}

const NOW = new Date(2026, 10, 5, 14, 0).getTime()
const daysAgo = (days: number) => new Date(2026, 10, 5 - days, 9, 0).toISOString()

const definition = defineFilters<Berth>({
  noun: ['berth', 'berths'],
  text: berth => [berth.name, berth.notes, berth.area],
  filters: [
    {
      kind: 'choice', id: 'area', label: 'Area', value: berth => berth.area ?? '',
      options: [{ value: 'north', label: 'North quay' }, { value: 'south', label: 'South quay' }],
      optionLabel: value => value || 'No area',
    },
    { kind: 'choice', id: 'tag', label: 'Tag', value: berth => berth.tags },
    { kind: 'choice', id: 'size', label: 'Size', single: true, value: berth => (berth.length ?? 0) > 20 ? 'large' : 'small' },
    { kind: 'yes-no', id: 'covered', label: 'Roof', yes: 'Covered', no: 'Open air', value: berth => berth.covered },
    { kind: 'date', id: 'booked', label: 'Booked', presets: ['hour', 'today', '7d'], value: berth => berth.booked },
  ],
  sorts: [
    { id: 'name', label: 'Name', by: berth => berth.name },
    { id: 'longest', label: 'Longest first', by: berth => berth.length, descending: true },
    { id: 'source', label: 'As listed' },
  ],
})

const BERTHS: Berth[] = [
  { name: 'Pier 10', notes: 'Fuel pump', area: 'north', tags: ['fuel', 'power'], covered: false, length: 30, booked: daysAgo(0) },
  { name: 'Pier 2', notes: null, area: 'south', tags: ['power'], covered: true, length: 12, booked: daysAgo(3) },
  { name: 'Slipway', area: null, tags: [], covered: false, length: null, booked: null },
  { name: 'Basin', notes: 'Near the FUEL dock', area: 'west', tags: ['power', 'power'], covered: true, length: 30, booked: daysAgo(40) },
]

const index = createRowIndex(BERTHS, definition)
const names = (state: FilterState) => index.filter(state, NOW).map(berth => berth.name)
const with_ = (...steps: Array<(state: FilterState) => FilterState>) =>
  steps.reduce((state, step) => step(state), withSort(DEFAULT_STATE, 'source'))

describe('search', () => {
  it('ignores case and needs every word, in any field and order', () => {
    expect(names(with_(s => withSearch(s, 'fuel')))).toEqual(['Pier 10', 'Basin'])
    expect(names(with_(s => withSearch(s, '  PUMP pier ')))).toEqual(['Pier 10'])
    expect(names(with_(s => withSearch(s, 'pump slipway')))).toEqual([])
  })

  it('ignores accents, in the text and in the search', () => {
    const rows = [{ ...BERTHS[0], name: 'Môle Zoë' }, { ...BERTHS[1], name: 'Mole Zoe' }]
    const own = createRowIndex(rows, definition)
    for (const search of ['mole zoe', 'MÔLE', 'zoe\u0308']) expect(own.filter(withSearch(DEFAULT_STATE, search), NOW)).toHaveLength(2)
  })

  it('does not match across the border of two fields', () => {
    expect(names(with_(s => withSearch(s, '10fuel')))).toEqual([])
  })

  it('treats special characters as text', () => {
    expect(names(with_(s => withSearch(s, '.*')))).toEqual([])
  })
})

describe('filters', () => {
  it('ORs the values of one filter and ANDs different filters', () => {
    const quays = with_(s => toggleChoice(s, definition, 'area', 'north'), s => toggleChoice(s, definition, 'area', 'south'))
    expect(names(quays)).toEqual(['Pier 10', 'Pier 2'])
    expect(names(withYesNo(quays, 'covered', true))).toEqual(['Pier 2'])
  })

  it('matches a row that has the value among several', () => {
    expect(names(with_(s => toggleChoice(s, definition, 'tag', 'fuel')))).toEqual(['Pier 10'])
  })

  it('can select rows without a value', () => {
    expect(names(with_(s => toggleChoice(s, definition, 'area', '')))).toEqual(['Slipway'])
  })

  it('replaces the value of a single choice and drops it when toggled again', () => {
    const large = toggleChoice(DEFAULT_STATE, definition, 'size', 'large')
    const small = toggleChoice(large, definition, 'size', 'small')
    expect(small.choices.size).toEqual(['small'])
    expect(isFiltered(toggleChoice(small, definition, 'size', 'small'))).toBe(false)
  })

  it('tells yes, no and any apart', () => {
    expect(names(with_(s => withYesNo(s, 'covered', true)))).toEqual(['Pier 2', 'Basin'])
    expect(names(with_(s => withYesNo(s, 'covered', false)))).toEqual(['Pier 10', 'Slipway'])
    expect(names(with_(s => withYesNo(s, 'covered', true), s => withYesNo(s, 'covered', null)))).toHaveLength(4)
  })

  it('never changes the state it is given', () => {
    const before = structuredClone(DEFAULT_STATE)
    toggleChoice(DEFAULT_STATE, definition, 'area', 'north')
    withYesNo(DEFAULT_STATE, 'covered', true)
    withDateRange(DEFAULT_STATE, 'booked', { preset: 'today' })
    expect(DEFAULT_STATE).toEqual(before)
  })
})

describe('dates', () => {
  const booked = (range: Parameters<typeof withDateRange>[2]) => names(with_(s => withDateRange(s, 'booked', range)))

  it('reads relative ranges from the clock it is given', () => {
    const state = with_(s => withDateRange(s, 'booked', { preset: 'today' }))
    expect(names(state)).toEqual(['Pier 10'])
    expect(index.filter(state, NOW + 24 * 3_600_000)).toEqual([])
    expect(booked({ preset: '7d' })).toEqual(['Pier 10', 'Pier 2'])
    expect(booked({ preset: 'hour' })).toEqual([])
  })

  it('includes both ends of a range of days, in either order, and open ends', () => {
    expect(booked({ from: '2026-11-02', to: '2026-11-02' })).toEqual(['Pier 2'])
    expect(booked({ from: '2026-11-05', to: '2026-11-02' })).toEqual(['Pier 10', 'Pier 2'])
    expect(booked({ from: '2026-11-03' })).toEqual(['Pier 10'])
    expect(booked({ to: '2026-11-02' })).toEqual(['Pier 2', 'Basin'])
  })

  it('shows a year that is still being typed as typed', () => {
    const [chip] = activeFilters(definition, withDateRange(DEFAULT_STATE, 'booked', { from: '0020-11-05' }))
    expect(chip.text).toBe('From Nov 5, 0020')
  })

  it('leaves out rows without a readable date', () => {
    const rows = [{ ...BERTHS[0], booked: 'soon' }, { ...BERTHS[0], booked: NOW - 1 }]
    const state = withDateRange(DEFAULT_STATE, 'booked', { preset: '7d' })
    expect(createRowIndex(rows, definition).filter(state, NOW)).toEqual([rows[1]])
  })

  describe('in other time zones', () => {
    const zone = process.env.TZ
    afterEach(() => {
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
    })

    it.each(['America/Los_Angeles', 'Pacific/Auckland'])('keeps a date without a time on its own day in %s', zoneName => {
      process.env.TZ = zoneName
      const due = { ...BERTHS[0], booked: '2026-11-05' }
      const on = (day: string) => createRowIndex([due], definition)
        .filter(withDateRange(DEFAULT_STATE, 'booked', { from: day, to: day }), NOW).length
      expect([on('2026-11-04'), on('2026-11-05'), on('2026-11-06')]).toEqual([0, 1, 0])
    })

    it('ends the day at midnight when the clocks change', () => {
      process.env.TZ = 'Europe/Amsterdam'
      expect(new Date(2026, 9, 25, 12).getTimezoneOffset()).not.toBe(new Date(2026, 9, 24, 12).getTimezoneOffset())
      const late = { ...BERTHS[0], booked: new Date(2026, 9, 25, 23, 30).toISOString() }
      const next = { ...BERTHS[0], booked: new Date(2026, 9, 26, 0, 0).toISOString() }
      const state = withDateRange(DEFAULT_STATE, 'booked', { from: '2026-10-25', to: '2026-10-25' })
      expect(createRowIndex([late, next], definition).filter(state, NOW)).toEqual([late])
    })
  })
})

describe('sorting', () => {
  it('uses the first option by default and sorts numbers in text by value', () => {
    expect(names(DEFAULT_STATE)).toEqual(['Basin', 'Pier 2', 'Pier 10', 'Slipway'])
  })

  it('keeps the listed order for ties and puts missing values last', () => {
    expect(names(withSort(DEFAULT_STATE, 'longest'))).toEqual(['Pier 10', 'Basin', 'Pier 2', 'Slipway'])
  })

  it('lets a second value decide between rows with the same first one', () => {
    const own = defineFilters<Berth>({
      ...definition, sorts: [{ id: 'both', label: 'Longest first', by: berth => [berth.length === null ? null : -berth.length, berth.name] }],
    })
    expect(createRowIndex(BERTHS, own).filter(DEFAULT_STATE, NOW).map(({ name }) => name)).toEqual(['Basin', 'Pier 10', 'Pier 2', 'Slipway'])
  })

  it('leaves the rows it is given alone', () => {
    const rows = [...BERTHS]
    createRowIndex(rows, definition).filter(DEFAULT_STATE, NOW)
    expect(rows).toEqual(BERTHS)
  })
})

describe('options', () => {
  it('counts over all rows, whatever else is selected, with listed options first', () => {
    const state = with_(s => withSearch(s, 'slipway'), s => withYesNo(s, 'covered', true))
    expect(index.options('area', state, NOW)).toEqual([
      { value: 'north', label: 'North quay', count: 1 },
      { value: 'south', label: 'South quay', count: 1 },
      { value: '', label: 'No area', count: 1 },
      { value: 'west', label: 'west', count: 1 },
    ])
  })

  it('counts a repeated value once per row', () => {
    expect(index.options('tag', DEFAULT_STATE, NOW)).toEqual([
      { value: 'fuel', label: 'fuel', count: 1 },
      { value: 'power', label: 'power', count: 3 },
    ])
  })

  it('keeps a selected value that is no longer in the data, so it can be switched off', () => {
    const state = toggleChoice(DEFAULT_STATE, definition, 'tag', 'crane')
    expect(index.options('tag', state, NOW)).toContainEqual({ value: 'crane', label: 'crane', count: 0 })
  })

  it('counts yes and no, and each date range', () => {
    expect(index.options('covered', DEFAULT_STATE, NOW)).toEqual([
      { value: 'yes', label: 'Covered', count: 2 },
      { value: 'no', label: 'Open air', count: 2 },
    ])
    expect(index.options('booked', DEFAULT_STATE, NOW)).toEqual([
      { value: 'hour', label: 'Last hour', count: 0 },
      { value: 'today', label: 'Today', count: 1 },
      { value: '7d', label: 'Last 7 days', count: 2 },
    ])
  })
})

describe('chips and clearing', () => {
  const state = with_(
    s => withSearch(s, 'pier'),
    s => toggleChoice(s, definition, 'area', 'north'),
    s => toggleChoice(s, definition, 'area', 'south'),
    s => withYesNo(s, 'covered', false),
    s => withDateRange(s, 'booked', { from: '2026-11-01' }),
  )

  it('lists one chip per value with readable text', () => {
    expect(activeFilters(definition, state)).toEqual([
      { filterId: 'area', value: 'north', label: 'Area', text: 'North quay' },
      { filterId: 'area', value: 'south', label: 'Area', text: 'South quay' },
      { filterId: 'covered', value: 'no', label: 'Roof', text: 'Open air' },
      { filterId: 'booked', value: 'range', label: 'Booked', text: 'From Nov 1, 2026' },
    ])
  })

  it('describes each kind of date range', () => {
    const text = (range: Parameters<typeof withDateRange>[2]) =>
      activeFilters(definition, withDateRange(DEFAULT_STATE, 'booked', range))[0]?.text
    expect(text({ preset: '7d' })).toBe('Last 7 days')
    expect(text({ to: '2026-11-05' })).toBe('Until Nov 5, 2026')
    expect(text({ from: '2026-11-05', to: '2026-11-01' })).toBe('Nov 1, 2026 to Nov 5, 2026')
    expect(text({ from: '2026-11-05', to: '2026-11-05' })).toBe('Nov 5, 2026')
    expect(text({})).toBeUndefined()
  })

  it('clears one value, one filter, or everything but the order', () => {
    expect(clearFilter(state, 'area', 'north').choices.area).toEqual(['south'])
    expect(clearFilter(state, 'area').choices).toEqual({})
    expect(activeFilters(definition, clearFilter(state, 'covered')).map(chip => chip.filterId)).toEqual(['area', 'area', 'booked'])
    expect(isFiltered(clearFilter(clearFilter(clearFilter(state, 'area'), 'covered'), 'booked'))).toBe(true)

    const cleared = clearAll(state)
    expect(isFiltered(cleared)).toBe(false)
    expect(cleared.sort).toBe('source')
  })

  it('does not count blank search text as a filter', () => {
    expect(isFiltered(withSearch(DEFAULT_STATE, '   '))).toBe(false)
  })
})

describe('saved state', () => {
  const full = [
    (s: FilterState) => withSearch(s, 'pier'),
    (s: FilterState) => toggleChoice(s, definition, 'tag', 'fuel'),
    (s: FilterState) => withYesNo(s, 'covered', false),
    (s: FilterState) => withDateRange(s, 'booked', { preset: '7d' }),
  ].reduce((s, step) => step(s), withSort(DEFAULT_STATE, 'longest'))

  it('survives a trip through JSON', () => {
    expect(parseFilterState(definition, JSON.parse(JSON.stringify(serializeFilterState(full))))).toEqual(full)
  })

  it('writes only what is set', () => {
    expect(serializeFilterState(DEFAULT_STATE)).toEqual({})
    expect(serializeFilterState(withYesNo(DEFAULT_STATE, 'covered', false))).toEqual({ yesNo: { covered: false } })
  })

  it.each([
    ['nothing', undefined], ['null', null], ['text', 'pier'], ['a list', ['pier']], ['a number', 7],
    ['wrong types', { search: 4, choices: 'x', yesNo: [], dates: null, sort: {} }],
    ['filters that no longer exist', { choices: { colour: ['red'] }, yesNo: { heated: true }, dates: { built: { preset: 'today' } }, sort: 'price' }],
    ['a filter that changed its kind', { choices: { covered: ['yes'] }, yesNo: { area: true }, dates: { tag: { preset: 'today' } } }],
    ['broken values', { choices: { area: [3, null, {}] }, yesNo: { covered: 'yes' }, dates: { booked: { preset: 'decade' } } }],
    ['impossible days', { dates: { booked: { from: '2026-02-30', to: 'tomorrow' } } }],
    ['a range this view does not offer', { dates: { booked: { preset: '90d' } } }],
  ])('falls back to no filters for %s', (_name, raw) => {
    expect(parseFilterState(definition, raw)).toEqual(DEFAULT_STATE)
  })

  it('keeps the usable part of partly broken data', () => {
    const raw = {
      search: 'pier',
      choices: { area: ['north', 5, 'north'], size: ['large', 'small'] },
      dates: { booked: { from: '2026-11-01', to: 'x' } },
    }
    expect(parseFilterState(definition, raw)).toEqual({
      ...DEFAULT_STATE,
      search: 'pier',
      choices: { area: ['north'], size: ['large'] },
      dates: { booked: { from: '2026-11-01' } },
    })
  })
})

describe('starting filters', () => {
  const withStart = defineFilters<Berth>({ ...definition, start: { yesNo: { covered: true } } })

  it('apply until the user chose something, and stay off once cleared', () => {
    expect(startState(withStart).yesNo).toEqual({ covered: true })
    expect(parseFilterState(withStart, undefined).yesNo).toEqual({ covered: true })
    expect(parseFilterState(withStart, serializeFilterState(clearAll(startState(withStart)))).yesNo).toEqual({})
  })
})

describe('defineFilters', () => {
  it('rejects two filters with the same id', () => {
    const [area] = definition.filters
    expect(() => defineFilters<Berth>({ ...definition, filters: [area, area] })).toThrow(/area/)
  })
})

describe('20,000 rows', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('reads and lowercases each row once, however often the filters change', () => {
    const SIZE = 20_000
    const reads = { text: 0, choice: 0, yesNo: 0, date: 0, sort: 0 }
    const rows = Array.from({ length: SIZE }, (_, i) => ({ id: i, title: `Issue ${i}`, label: `label-${i % 5000}` }))
    const counted = defineFilters<(typeof rows)[number]>({
      noun: ['issue', 'issues'],
      text: row => { reads.text++; return [row.title, row.label] },
      filters: [
        { kind: 'choice', id: 'label', label: 'Label', value: row => { reads.choice++; return row.label } },
        { kind: 'yes-no', id: 'even', label: 'Even', yes: 'Even', no: 'Odd', value: row => { reads.yesNo++; return row.id % 2 === 0 } },
        { kind: 'date', id: 'at', label: 'At', presets: ['30d'], value: row => { reads.date++; return NOW - row.id * 60_000 } },
      ],
      sorts: [{ id: 'new', label: 'Newest', by: row => { reads.sort++; return row.id }, descending: true }],
    })
    const lower = vi.spyOn(String.prototype, 'toLowerCase')
    const membership = vi.spyOn(Array.prototype, 'includes')

    const big = createRowIndex(rows, counted)
    // Half of the 5,000 labels: comparing each row with each selected label would be 50 million steps.
    const labels = Array.from({ length: 2500 }, (_, i) => `label-${i * 2}`)
    let state: FilterState = { ...DEFAULT_STATE, choices: { label: labels }, dates: { at: { preset: '30d' } }, yesNo: { even: true } }
    for (const typed of ['i', 'is', 'iss', 'issu', 'issue', 'issue 1', 'issue 19', 'issue 199', 'issue 1999', 'issue 19998']) {
      state = withSearch(state, typed)
      big.filter(state, NOW)
      big.options('label', state, NOW)
      big.options('at', state, NOW)
    }

    expect(big.filter(state, NOW).map(row => row.id)).toEqual([19_998])
    expect(reads).toEqual({ text: SIZE, choice: SIZE, yesNo: SIZE, date: SIZE, sort: SIZE })
    expect(lower.mock.calls.length).toBeLessThan(SIZE + 100)
    expect(membership.mock.calls.length).toBeLessThan(100)
  })
})
