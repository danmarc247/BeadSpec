// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { detectDimensionGroups, parseFilterDimensions } from '../../lib/filterParser'
import { HARBOR } from '../../test/app'
import { cleanUp, mockBackend, render } from '../../test/render'
import { FiltersPopover } from './FiltersPopover'

afterEach(cleanUp)

/** Issues that count how often their labels are read. */
function countedTasks(labels: string[][]) {
  const counter = { reads: 0 }
  const tasks = labels.map((own, i) => Object.defineProperty({ ...HARBOR.tasks[0], id: `x-${i}` }, 'labels', { get: () => { counter.reads++; return own } }))
  return { counter, tasks }
}

const LABELS = [['area:dock', 'size:s'], ['area:dock', 'size:l'], ['area:crane', 'size:s'], ['team:north']]
const groups = detectDimensionGroups(parseFilterDimensions(LABELS.flat()).dimensions)
const figures = () => Object.fromEntries([...document.querySelectorAll('button')].map(el => {
  const texts = [...el.querySelectorAll('span')].map(span => span.textContent).filter(Boolean)
  return [texts[0], texts[texts.length - 1]]
}))

describe('the label filters', () => {
  it('count a label with every filter but its own', async () => {
    mockBackend()
    const { tasks } = countedTasks(LABELS)
    await render(<FiltersPopover groups={groups} activeFilters={{ area: ['dock'] }} allTasks={tasks} onToggle={() => {}} />)
    // Every area can still be picked, while the other labels are those of the dock.
    expect(figures()).toMatchObject({ area: '3', dock: '2', crane: '1', size: '2', team: '0' })
  })

  it('are counted again only when the issues or filters changed', async () => {
    mockBackend()
    const { counter, tasks } = countedTasks(LABELS)
    const activeFilters = { area: ['dock'] }
    const show = (filters = activeFilters) => render(<FiltersPopover groups={groups} activeFilters={filters} allTasks={tasks} onToggle={() => {}} />)
    await show()
    counter.reads = 0
    await show()
    expect(counter.reads).toBe(0)
    await show({ area: ['crane'] })
    expect(counter.reads).toBeGreaterThan(0)
    expect(figures()).toMatchObject({ size: '1' })
  })
})
