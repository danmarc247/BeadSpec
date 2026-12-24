// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { HARBOR, click, closeApp, find, focus, press, renderApp, row, rowIds, text, type } from '../../test/app'

afterEach(closeApp)

// `bd mol pour` made this run in the recorded project: two steps, and a gate that is a system item.
const RUN = 'harbor-mol-138'
const STEPS = ['harbor-mol-9rw', 'harbor-mol-xxf']
const work = HARBOR.tasks.filter(task => !task.is_system)

const panel = () => document.querySelector<HTMLElement>('[aria-label="Issues"]')!
const runRow = () => find(`[data-run-row="${RUN}"]`, /mol-demo/)
const isOpen = () => runRow().getAttribute('aria-expanded') === 'true'
const search = () => document.querySelector<HTMLInputElement>('#filter-search')!
const steps = () => rowIds().filter(id => STEPS.includes(id))
const hash = () => JSON.parse(decodeURIComponent(window.location.hash.slice(1)))

describe('a workflow run in the issue list', () => {
  it('is one row that says what it holds, and opens in place', async () => {
    await renderApp({ hash: { filters: {} } })
    expect(steps()).toEqual([])
    expect(rowIds()).toHaveLength(work.length - STEPS.length)
    expect(isOpen()).toBe(false)
    expect(runRow().textContent).toContain('2 issues')
    expect(runRow().textContent).toContain('0 of 2 steps done')

    await click(runRow())
    expect(isOpen()).toBe(true)
    expect(steps().sort()).toEqual(STEPS)
    await click(runRow())
    expect(steps()).toEqual([])
  })

  it('changes no count, and the switch lists every step on its own', async () => {
    await renderApp({ hash: { filters: {} } })
    expect(find('button', /issues in this project/).getAttribute('aria-label')).toMatch(/^12 issues/)
    const toggle = () => find('[role=switch]', 'Fold 1 workflow run (2 issues)')
    expect(toggle().getAttribute('aria-checked')).toBe('true')

    await click(toggle())
    expect(hash().workflowSteps).toBe('separate')
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    expect(document.querySelector('[data-run-row]')).toBeNull()
    expect(rowIds()).toHaveLength(work.length)
    expect(find('button', /issues in this project/).getAttribute('aria-label')).toMatch(/^12 issues/)
  })

  it('is open while the user searches, and says how many of its steps match', async () => {
    await renderApp({ hash: { filters: {} } })
    await type(search(), 'design dock')
    expect(rowIds()).toEqual(['harbor-mol-9rw'])
    expect(runRow().textContent).toContain('1 issue')
    expect(runRow().textContent).toContain('0 of 2 steps done')
    // Closing it says nothing about the list without the search.
    await click(runRow())
    expect(rowIds()).toEqual([])
    await type(search(), '')
    await click(runRow())
    expect(steps()).toHaveLength(2)
  })

  it('says how many of its steps changed, and is open in the list of changed issues', async () => {
    const issue = { id: STEPS[0], is_new: false, status_before: null, text: false, comments: 1 }
    await renderApp({ hash: { filters: {} }, handlers: { get_unseen_issues: () => ({ issues: [issue], visit: null }) } })
    expect(runRow().textContent).toContain('1 changed')
    await click(find('button', 'Show'))
    expect(steps()).toEqual([STEPS[0]])
    expect(runRow().textContent).not.toContain('1 changed')
  })

  it('is in every group that has one of its steps, with only those', async () => {
    const tasks = HARBOR.tasks.map(task => task.id === STEPS[0] ? { ...task, status: 'closed' } : task)
    await renderApp({ hash: { filters: {}, groupBy: 'field:status' }, tasks })
    const rows = () => Array.from(document.querySelectorAll('[data-run-row]'))
    expect(rows()).toHaveLength(2)
    for (const element of rows()) expect(element.textContent).toMatch(/1 issue.*1 of 2 steps done/)
    await click(rows()[0])
    expect(steps()).toHaveLength(1)
  })

  it('holds its gates too when system items are shown', async () => {
    await renderApp({ hash: { filters: {}, systemItems: 'on' } })
    expect(rowIds()).not.toContain(RUN)
    await click(runRow())
    expect(rowIds()).toEqual(expect.arrayContaining([RUN, ...STEPS]))
  })

  it('is folded in Ready as well', async () => {
    const ready = HARBOR.ready.filter(({ task }) => STEPS.includes(task.id)).map(({ task }) => task.id)
    expect(ready.length).toBeGreaterThan(0)
    await renderApp({ hash: { view: 'ready' } })
    expect(steps()).toEqual([])
    await click(runRow())
    expect(steps()).toEqual(ready)
  })
})

describe('selecting', () => {
  it('ticks all listed steps of a folded run at once', async () => {
    await renderApp({ hash: { filters: {} } })
    const box = () => find('input', /^Select the 2 listed issues of mol-demo/, panel()) as HTMLInputElement
    await click(box())
    expect(text()).toContain('2 selected')
    expect(box().checked).toBe(true)
    await click(runRow())
    await click(find('input', `Select ${STEPS[0]}`, panel()))
    expect(text()).toContain('1 selected')
    expect(box().indeterminate).toBe(true)
  })

  it('takes in the steps of a folded run in a range', async () => {
    await renderApp({ hash: { filters: {} } })
    const rows = Array.from(panel().querySelectorAll('[data-issue-row], [data-run-row]'))
    const at = rows.indexOf(runRow())
    await click(row(rows[at - 1].getAttribute('data-issue-row')!))
    await click(rows[at + 1], { shiftKey: true })
    expect(text()).toContain('4 selected')
  })
})

describe('the keyboard', () => {
  it('goes over the run, opens it with Enter and then walks its steps', async () => {
    const app = await renderApp({ hash: { filters: {} } })
    const rows = Array.from(panel().querySelectorAll<HTMLElement>('[data-issue-row], [data-run-row]'))
    await focus(rows[rows.indexOf(runRow()) - 1])
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: 'Enter', code: 'Enter' }, document.body)
    expect(isOpen()).toBe(true)
    await press({ key: 'j', code: 'KeyJ' }, document.body)
    await press({ key: 'Enter', code: 'Enter' }, document.body)
    expect(STEPS).toContain(app.activeTab())
  })

  it('does not change the status of a step that is not highlighted', async () => {
    await renderApp({ hash: { filters: {} } })
    await focus(runRow())
    await press({ key: ' ', code: 'Space' }, document.body)
    expect(document.querySelector('[aria-label="Change status"]')).toBeNull()
  })
})

it('marks the run that holds the open issue', async () => {
  const app = await renderApp({ hash: { filters: {} } })
  await click(runRow())
  await click(row(STEPS[0]))
  expect(app.activeTab()).toBe(STEPS[0])
  expect(runRow().getAttribute('aria-current')).toBeNull()
  await click(runRow())
  expect(runRow().getAttribute('aria-current')).toBe('true')
})

it('leads to the issue the run started with', async () => {
  const app = await renderApp({ hash: { filters: {} } })
  await click(find('button', `Open ${RUN}`, panel()))
  expect(app.activeTab()).toBe(RUN)
})
