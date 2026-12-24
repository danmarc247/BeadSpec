// @vitest-environment jsdom
import { rendersDuring } from '../../test/renders' // before React
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_FILTERS } from '../../lib/hashState'
import { HARBOR, click, closeApp, find, press, renderApp, settle, text } from '../../test/app'
import { changeableIssues } from '../../test/issues'

afterEach(closeApp)

const [first] = HARBOR.tasks.filter(task => task.status === 'open' && !task.is_system)
  .sort((a, b) => a.priority - b.priority || b.updated_at.localeCompare(a.updated_at))
const closed = HARBOR.tasks.find(task => task.status === 'closed')!
const column = (key: string) => document.querySelector<HTMLElement>(`[data-board-column="${key}"]`)!
const cardIn = (key: string, id: string) => column(key).querySelector<HTMLElement>(`[data-issue-row="${id}"]`)

async function openBoard(local: Record<string, string> = {}) {
  const issues = changeableIssues()
  const app = await renderApp({ hash: { view: 'board', filters: DEFAULT_FILTERS }, handlers: issues.handlers, local })
  return { ...app, issues }
}

const by = (value: string, folded: string[] = []) => ({ 'beadspec:board': JSON.stringify({ state: { by: value, folded }, version: 0 }) })

describe('the board', () => {
  it('has a column for each status, closed issues included, although the list leaves them out', async () => {
    // Folded, so that the columns at the end are on screen, too.
    await openBoard(by('status', ['status:open', 'status:in_progress', 'status:blocked']))
    for (const status of ['open', 'in_progress', 'blocked', 'closed']) expect(column(status), status).not.toBeNull()
    expect(cardIn('closed', closed.id)).not.toBeNull()
  })

  it('moves the highlighted card with the keyboard, and takes the move back', async () => {
    const { issues } = await openBoard()
    await press({ key: 'ArrowRight' })
    await press({ key: 'ArrowRight', shiftKey: true })
    await settle()
    expect(issues.get(first.id).status).toBe('in_progress')
    expect(cardIn('in_progress', first.id)).not.toBeNull()

    await press({ key: 'z', ctrlKey: true })
    await settle()
    expect(cardIn('open', first.id)).not.toBeNull()
  })

  it('uses the status filter of the list when the columns are not statuses', async () => {
    await openBoard(by('assignee'))
    expect(find('button', 'Columns: Assignee')).toBeTruthy()
    expect(text()).toContain('Not assigned')
    expect(document.querySelector(`[data-issue-row="${closed.id}"]`)).toBeNull()
  })

  it('keeps folded columns folded', async () => {
    await openBoard(by('status', ['status:open']))
    expect(cardIn('open', first.id)).toBeNull()
    await click(find('button', /^Unfold Open/))
    expect(cardIn('open', first.id)).not.toBeNull()
    expect(JSON.parse(localStorage.getItem('beadspec:board')!).state.folded).toEqual([])
  })

  it('has one card for the steps of a workflow run, which opens in place', async () => {
    await openBoard()
    const steps = ['harbor-mol-9rw', 'harbor-mol-xxf']
    const runCard = () => find('[data-run-row="harbor-mol-138"]', /2 issues here/)
    for (const id of steps) expect(cardIn('open', id)).toBeNull()
    await click(runCard())
    expect(runCard().getAttribute('aria-expanded')).toBe('true')
    for (const id of steps) expect(cardIn('open', id)).not.toBeNull()
  })

  it('draws two cards when the highlight moves', async () => {
    await openBoard()
    await press({ key: 'ArrowRight' })
    const counts = await rendersDuring(async () => { await press({ key: 'j' }) })
    expect(counts.CardFrame).toBe(2)
  })
})
