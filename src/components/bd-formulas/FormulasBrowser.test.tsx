// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../../hooks/useProject'
import { useViewFilterStore } from '../../stores/viewFilterStore'
import { cleanUp, click, find, findAll, mockBackend, render, type, wait } from '../../test/render'
import recorded from './fixtures/formula-list.json'
import { FormulasBrowser } from './FormulasBrowser'

async function open(formulas: unknown[]) {
  mockBackend({ handlers: { bd_formula_list: () => JSON.stringify(formulas) } })
  await render(<QueryClientProvider client={new QueryClient()}><FormulasBrowser /></QueryClientProvider>)
  await wait()
}
const listed = () => [...document.querySelectorAll('[data-formula]')].map(card => card.getAttribute('data-formula'))

beforeEach(() => {
  useProjectStore.setState({ activeProject: '/projects/harbor' })
  useViewFilterStore.setState({ projects: {} })
})
afterEach(cleanUp)

describe('FormulasBrowser', () => {
  it('finds formulas by text in the name or description', async () => {
    await open(recorded)
    expect(listed()).toHaveLength(6)
    await type(find<HTMLInputElement>('input', 'Search formulas'), 'publish')
    expect(listed()).toEqual(['release-checklist', 'security-gate'])
    expect(document.body.textContent).toContain('2 of 6 formulas')
  })

  it('filters by type, location and needed input', async () => {
    await open(recorded)
    await click(find('button', 'Type'))
    await click(find('[role=checkbox]', 'Workflow, 4'))
    await click(find('button', 'Location'))
    await click(find('[role=radio]', 'Shared, 2'))
    expect(listed()).toEqual(['weekly-triage'])
    await click(find('button', 'Clear all'))

    await click(find('button', 'Input'))
    await click(find('[role=radio]', 'Needs input, 3'))
    expect(listed()).toEqual(['mol-do-work', 'release-checklist', 'weekly-triage'])
  })

  it('offers to start only what makes sense alone', async () => {
    await open(recorded)
    const kinds = recorded.filter(({ type }) => type === 'expansion' || type === 'aspect').map(({ name }) => name)
    expect(kinds.length).toBeGreaterThan(0)
    expect(findAll('button', /^Start /).map(button => button.getAttribute('aria-label')?.slice(6)).sort())
      .toEqual(recorded.map(({ name }) => name).filter(name => !kinds.includes(name)).sort())
    expect(document.body.textContent).toContain('Used by other formulas')
  })

  it('sorts by number of steps', async () => {
    await open(recorded)
    await click(find('button', 'Sort: Name'))
    await click(find('[role=radio]', 'Most steps first'))
    expect(listed().slice(0, 3)).toEqual(['release-checklist', 'incident-review', 'mol-do-work'])
  })

  it('never shows the formulas of the previous project', async () => {
    const answers: Record<string, (value: string) => void> = {}
    mockBackend({ handlers: { bd_formula_list: ({ projectId }) => new Promise(resolve => { answers[String(projectId)] = resolve }) } })
    await render(<QueryClientProvider client={new QueryClient()}><FormulasBrowser /></QueryClientProvider>)
    await act(async () => useProjectStore.setState({ activeProject: '/projects/tidepool' }))
    await wait()
    await act(async () => {
      answers['/projects/tidepool']?.(JSON.stringify([{ name: 'count-crabs' }]))
      answers['/projects/harbor']?.(JSON.stringify(recorded))
    })
    await wait()
    expect(listed()).toEqual(['count-crabs'])
  })

  it('tells hidden formulas from a project without formulas', async () => {
    await open(recorded)
    await type(find<HTMLInputElement>('input', 'Search formulas'), 'nothing like this')
    expect(document.body.textContent).toContain('Nothing matches these filters')
    expect(document.body.textContent).not.toContain('No formulas available')
    await cleanUp()

    await open([])
    expect(document.body.textContent).toContain('No formulas available')
    expect(findAll('button', 'Clear filters')).toHaveLength(0)
  })
})
