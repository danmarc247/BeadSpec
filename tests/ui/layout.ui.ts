import type { Locator, Page } from '@playwright/test'
import { ISSUE, expect, issueRow, openTab, openView, test, workspaceTabs } from './demo'

// Faults that only show in a real browser: cut-off text, parts past the window, columns
// that do not line up. The smallest usual laptop window makes most of them visible.
test.use({ viewport: { width: 1280, height: 800 } })

const box = async (locator: Locator) => (await locator.boundingBox())!
const isInWindow = async (page: Page, locator: Locator) => {
  const { x, y, width, height } = await box(locator)
  const size = page.viewportSize()!
  return x >= 0 && y >= 0 && x + width <= size.width && y + height <= size.height
}

test('side panels reach from the top to the bottom of the window', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Memory')
  await page.getByRole('list', { name: 'Notes' }).getByRole('button', { name: /^Work log/ }).first().click()
  const panel = page.getByRole('dialog')
  await expect.poll(() => box(panel)).toMatchObject({ y: 0, height: 800 })
  await page.keyboard.press('Escape')

  await openView(page, 'Health')
  await openTab(page, 'Sessions')
  await page.getByRole('button', { name: /^reservations API/ }).click()
  await expect.poll(() => box(panel)).toMatchObject({ y: 0, height: 800 })
})

test('notes stand under the title of their issue, and fit a narrow window', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Memory')
  const notes = page.getByRole('list', { name: 'Notes' })
  await expect(notes.getByRole('heading', { name: 'Login redirect loops' })).toBeVisible()
  await page.setViewportSize({ width: 520, height: 700 })
  expect(await notes.evaluate(list => list.parentElement!.scrollWidth - list.parentElement!.clientWidth)).toBe(0)
  const cutOff = await notes.getByRole('button').evaluateAll(all => all.filter(note => note.scrollWidth > note.clientWidth).map(note => note.textContent))
  expect(cutOff).toEqual([])
})

test('the counting rules of Progress open inside the window', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Progress')
  await page.getByRole('button', { name: 'How this is counted' }).click()
  const rules = page.getByRole('dialog')
  await expect(rules).toBeVisible()
  await expect.poll(() => isInWindow(page, rules)).toBe(true)
})

test('short menus are as wide as their choices need', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  const menuWidth = async () => (await box(page.getByRole('dialog'))).width
  for (const name of ['in progress', 'Priority: Critical']) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect.poll(menuWidth).toBeLessThan(200)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  await workspaceTabs(page).click({ button: 'right' })
  await expect.poll(menuWidth).toBeLessThan(200)
  await page.keyboard.press('Escape')
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: 'Status', exact: true }).click()
  await expect.poll(menuWidth).toBeLessThan(200)
})

test('the percentages of all plans and groups line up', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Progress')
  const values = page.locator('[data-tour="progress-plans"] li').getByText(/^\d+%$/)
  await expect(values.first()).toBeVisible()
  const edges = await values.evaluateAll(all => all.map(value => Math.round(value.getBoundingClientRect().right)))
  expect(edges.length).toBeGreaterThan(5)
  expect(new Set(edges).size).toBe(1)
})

test('Progress counts one and several items in proper sentences', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Progress')
  await expect(page.locator('[data-tour="progress-next"]')).toContainText('1 item waits for it.')
  await expect(page.locator('[data-tour="progress-next"]')).toContainText('2 items wait for it.')
  await expect(page.locator('[data-tour="progress-plans"]')).toContainText('1 waiting for its turn')
  await expect(page.locator('[data-tour="progress-plans"]')).toContainText('2 waiting for their turn')
})

test('the activity of an issue shows no cut-off issue ID', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await openTab(page, 'Activity')
  await expect(page.getByText('Dolt', { exact: true })).toBeVisible()
  await expect(page.getByText('harbor-', { exact: true })).toHaveCount(0)
})

test('the labels of a change card stay on one line', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'OpenSpec')
  const [blockedBy, blocking] = [page.getByText('Blocked by', { exact: true }), page.getByText('Blocking', { exact: true })]
  await expect(blockedBy.first()).toBeVisible()
  expect((await box(blockedBy.first())).height).toBe((await box(blocking.first())).height)
})

test('Quick Capture uses the font of the app', async ({ page, openDemo }) => {
  await openDemo({ window: 'quick-capture' })
  await expect(page.getByRole('textbox')).toBeFocused()
  expect(await page.evaluate(() => [...document.fonts].some(font => font.family.includes('Inter Variable')))).toBe(true)
})

test('an issue filed by a worker names the worker once', async ({ page, openDemo }) => {
  await openDemo()
  const row = issueRow(page, 'Outdated image decoder has a known vulnerability')
  await expect(row).toBeVisible()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog').getByText('For project managers').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close settings' }).click()
  await expect(row.getByText('audit', { exact: true })).toHaveCount(1)
})

for (const width of [1024, 1280, 1440]) {
  test(`the counts in the top bar stay clear of their neighbours at ${width} px`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width, height: 800 })
    await openDemo({ issues: 3000, gitnexus: 'stale' })
    const total = page.getByRole('button', { name: /Clear all filters$/ })
    await expect(total).toContainText('30')
    const neighbour = page.getByRole('button', { name: /^GitNexus/ })
    await expect(neighbour).toBeVisible()
    const counts = page.locator('[data-tour="issue-counts"]').getByRole('button')
    const other = await box(neighbour)
    const overlapping = (await counts.all()).map(async count => {
      const { x, y, width: size, height } = await box(count)
      return x < other.x + other.width && other.x < x + size && y < other.y + other.height && other.y < y + height
    })
    expect(await Promise.all(overlapping)).not.toContain(true)
  })
}

test('all tabs of an issue are in reach in a split pane', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await workspaceTabs(page).click({ button: 'right' })
  await page.getByRole('button', { name: 'Split Right' }).click()
  await page.getByText('Where do you want to start?').click()
  await issueRow(page, 'Berth reservations v2').click()
  const lists = page.getByRole('tablist').filter({ has: page.getByRole('tab', { name: 'Dependencies' }) })
  await expect(lists).toHaveCount(2)
  const hidden = await lists.evaluateAll(all => all.flatMap(list => {
    const { left, right } = list.getBoundingClientRect()
    return [...list.querySelectorAll('[role="tab"]')]
      .filter(tab => { const at = tab.getBoundingClientRect(); return at.left < left || at.right > right })
      .map(tab => tab.textContent)
  }))
  expect(hidden).toEqual([])
  // On one line, too.
  for (const list of await lists.all()) expect((await box(list)).height).toBeLessThan(50)
})

test('the bar for selected issues needs one line', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click({ modifiers: ['ControlOrMeta'] })
  const bar = page.locator('[data-tour="bulk-actions"]')
  await expect(bar).toBeVisible()
  expect((await box(bar)).height).toBeLessThan(50)
})

test('a failed start says in words what is wrong', async ({ page, openDemo }) => {
  await openDemo({ scenario: 'connect-error' })
  await expect(page.getByRole('heading', { name: 'Could not open harbor' })).toBeVisible()
  await expect(page.getByText(/database is not running/)).toHaveCount(1)
  await expect(page.getByText('server_not_running:3307')).toBeHidden()
  await page.getByText('Technical details').click()
  await expect(page.getByText('server_not_running:3307')).toBeVisible()
  await page.getByRole('button', { name: 'Choose', exact: true }).click()
  await expect(page.getByRole('button', { name: '+ Add project…' })).toBeVisible()
})

// Windows draws a scrollbar with arrows for a single pixel; other systems hide the fault.
test('rows that scroll sideways never scroll up and down', async ({ page, openDemo }) => {
  await openDemo({ issues: 20 })
  await issueRow(page, ISSUE.title).click()
  const faults = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[role=tablist], nav, [data-scroll-row]')]
    .filter(row => row.clientHeight > 0 && row.clientHeight < 80 && getComputedStyle(row).overflowX === 'auto')
    .filter(row => getComputedStyle(row).overflowY !== 'hidden')
    .map(row => row.getAttribute('aria-label') ?? row.textContent))
  for (const view of ['All', 'Health', 'OpenSpec', 'Gas City']) {
    await openView(page, view)
    await expect(page.locator('[role=tablist], [data-scroll-row]').first()).toBeVisible()
    expect(await faults(), view).toEqual([])
  }
})

test('a tab row that is too narrow keeps its tabs whole and reachable', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Health')
  await page.setViewportSize({ width: 360, height: 700 })
  const tabs = page.getByRole('tablist').first()
  expect(await tabs.evaluate(row => row.scrollWidth > row.clientWidth)).toBe(true)
  const last = tabs.getByRole('tab').last()
  await last.focus()
  const [row, tab] = [await box(tabs), await box(last)]
  expect(tab.x + tab.width).toBeLessThanOrEqual(row.x + row.width + 1)
})
