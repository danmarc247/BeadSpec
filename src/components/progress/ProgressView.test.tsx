// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseOptions } from '../../demo/options'
import { buildDemoProgressOverview } from '../../demo/progress'
import { DemoProject } from '../../demo/project'
import { click, closeApp, find, PROJECT, renderApp, settle, type } from '../../test/app'

afterEach(async () => {
  vi.useRealTimers()
  await closeApp()
})

const options = parseOptions(new URLSearchParams())
const FILTERS = `beadspec:progress-filters:${PROJECT}`

async function open(stored?: unknown) {
  const app = await renderApp({
    hash: { view: 'progress' },
    local: stored ? { [FILTERS]: JSON.stringify(stored) } : {},
    handlers: {
      get_progress_overview: ({ slotStarts }) =>
        buildDemoProgressOverview(options, new DemoProject(options), slotStarts as number[]),
    },
  })
  return { asked: () => app.calls.filter(call => call.command === 'get_progress_overview').length }
}

const chosen = () => find('[role=group]', 'Movement period').querySelector('[aria-pressed=true]')?.textContent
const trend = () => document.querySelector('[data-tour="progress-trend"]')?.textContent ?? ''
const finished = () => Number(/(\d+) finished in/.exec(trend())?.[1])

describe('the period', () => {
  it.each([
    [undefined, '24 hours'],
    [{ period: 7 }, '7 days'],
    [{ period: 30 }, '30 days'],
    [{ period: 90 }, '30 days'],
    [{ period: '1h' }, '1 hour'],
  ])('starts with %j as %s', async (stored, label) => {
    await open(stored)
    expect(chosen()).toBe(label)
  })

  it('changes and moves on with the clock without another request', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(2026, 10, 5, 14, 0) })
    const { asked } = await open({ period: '1h' })
    const before = asked()
    expect(finished()).toBeGreaterThan(0)

    await click(find('button', '7 days'))
    expect(finished()).toBeGreaterThan(10)
    await click(find('button', '1 hour'))

    // Nothing was finished since the data was read, so the last hour is empty after two hours.
    await act(async () => { vi.advanceTimersByTime(2 * 3_600_000) })
    await settle()
    expect(finished()).toBe(0)
    expect(asked()).toBe(before)
  })
})

describe('due work', () => {
  const due = () => document.querySelector('[data-tour="progress-due"]')

  it('lists the longest overdue first, and only that of the chosen plans', async () => {
    await open()
    expect(due()!.querySelector('li')!.textContent).toMatch(/^Login redirect loops.*2 days overdue\. In Progress\.$/)
    expect(due()!.textContent).toContain('Reject overlapping reservations')
    await type(find('input', 'Search plans and groups') as HTMLInputElement, 'Berth reservations')
    await settle()
    expect(due()!.textContent).toContain('Reject overlapping reservations')
    expect(due()!.textContent).not.toContain('Login redirect loops')
  })
})

it('opens a finished plan with costs by the name of its folder', async () => {
  const project = new DemoProject(options)
  const [plan] = buildDemoProgressOverview(options, project, [0]).closed_plans
  expect(plan.folder).not.toBe(plan.slug)
  await renderApp({
    hash: { view: 'progress' },
    handlers: {
      get_progress_overview: ({ slotStarts }) => buildDemoProgressOverview(options, project, slotStarts as number[]),
      list_agent_runs: () => [{ run_id: 'r', change_name: plan.slug, cost_usd_estimate: 9, input_tokens: 10, output_tokens: 5, turns: 1 }],
    },
  })
  await settle()
  await click(document.querySelector('[data-tour="progress-costs"] li button')!)
  expect(JSON.parse(decodeURIComponent(window.location.hash.slice(1)))).toMatchObject({ view: 'changes', openspec: { change: plan.folder } })
})
