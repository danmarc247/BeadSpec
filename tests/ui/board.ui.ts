import type { Locator, Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { auditRegionContrast } from './contrast'
import { ISSUE, expect, openView, test, typeText, type DemoQuery } from './demo'

const TIDE = { id: 'harbor-4fd', title: 'Tide table import drops the last row' }
/** In progress with maya, so closing it is refused at first. */
const HELD = ISSUE

const column = (page: Page, name: string) => page.locator('[data-board-column]').filter({ has: page.getByRole('heading', { name, exact: true }) })
const card = (page: Page | Locator, id: string) => page.locator(`[data-board-card="${id}"]`)

async function openBoard(page: Page, openDemo: (query?: DemoQuery) => Promise<void>, query?: DemoQuery) {
  await openDemo(query)
  await openView(page, 'Board')
  await expect(column(page, 'Open')).toBeVisible()
}

async function chooseColumns(page: Page, name: string) {
  await page.getByRole('button', { name: /^Columns:/ }).click()
  await page.getByRole('menuitemradio', { name }).click()
}

/** Other columns than the statuses use the filter of the list, which leaves blocked issues out at first. */
async function showBlocked(page: Page) {
  await page.getByRole('button', { name: /^Status/ }).click()
  await page.getByRole('checkbox', { name: /^Blocked/ }).click()
  await page.keyboard.press('Escape')
}

async function drag(page: Page, from: Locator, to: Locator) {
  const start = (await from.boundingBox())!
  await page.mouse.move(start.x + 40, start.y + 12)
  await page.mouse.down()
  await page.mouse.move(start.x + 60, start.y + 20, { steps: 3 })
  const end = (await to.boundingBox())!
  await page.mouse.move(end.x + end.width / 2, end.y + 120, { steps: 8 })
  await page.mouse.up()
}

test('a card is dragged to another status, and the move can be undone', async ({ page, openDemo }) => {
  await openBoard(page, openDemo)
  await expect(card(column(page, 'Open'), TIDE.id)).toBeVisible()
  await drag(page, card(page, TIDE.id), column(page, 'In Progress'))
  await expect(card(column(page, 'In Progress'), TIDE.id)).toBeVisible()
  await expect(page.getByText(`${TIDE.id}: status is now In Progress`)).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(card(column(page, 'Open'), TIDE.id)).toBeVisible()
})

test('the board scrolls while a card is dragged to its edge', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 1000, height: 720 })
  await openBoard(page, openDemo)
  const closed = page.locator('[data-board-column="closed"]')
  await expect(closed).not.toBeInViewport({ ratio: 0.3 })
  const from = (await card(page, TIDE.id).boundingBox())!
  await page.mouse.move(from.x + 40, from.y + 12)
  await page.mouse.down()
  await page.mouse.move(900, 400, { steps: 5 })
  await expect(async () => {
    // Moving on keeps the scrolling going, as a hand does.
    await page.mouse.move(985 + Math.random() * 5, 400)
    const box = await closed.boundingBox()
    expect(box !== null && box.x + 60 < 985).toBe(true)
  }).toPass({ timeout: 15_000 })
  const box = (await closed.boundingBox())!
  await page.mouse.move(box.x + 50, 400, { steps: 3 })
  await page.mouse.up()
  await expect(page.getByText(`${TIDE.id}: closed`)).toBeVisible()
})

test('the dragged card follows the pointer', async ({ page, openDemo }) => {
  await openBoard(page, openDemo)
  const start = (await card(page, TIDE.id).boundingBox())!
  await page.mouse.move(start.x + 40, start.y + 12)
  await page.mouse.down()
  await page.mouse.move(start.x + 340, start.y + 212, { steps: 8 })
  const box = (await page.locator('[data-drag-card]').boundingBox())!
  expect(Math.abs(box.x - (start.x + 300))).toBeLessThan(4)
  expect(Math.abs(box.y - (start.y + 200))).toBeLessThan(4)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(card(column(page, 'Open'), TIDE.id)).toBeVisible()
})

test('a narrow window shows the board or the open issue', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 720, height: 720 })
  await openBoard(page, openDemo)
  await card(page, TIDE.id).click()
  const panel = page.getByRole('complementary', { name: 'Open issue' })
  await expect(panel.getByRole('heading', { name: TIDE.title })).toBeVisible()
  await expect(column(page, 'Open')).toBeHidden()
  // The keys go to the next issue of the column.
  await page.keyboard.press('ArrowDown')
  await expect(panel.getByRole('heading', { name: TIDE.title })).toBeHidden()
  await page.keyboard.press('ArrowUp')
  await expect(panel.getByRole('heading', { name: TIDE.title })).toBeVisible()
  await panel.getByRole('button', { name: 'Back to the board' }).click()
  await expect(panel).toHaveCount(0)
  await expect(card(page, TIDE.id).getByRole('button')).toBeFocused()
})

test('a card that cannot be closed yet asks as the list does', async ({ page, openDemo }) => {
  await openBoard(page, openDemo)
  await card(page, HELD.id).getByRole('button').first().focus()
  await page.keyboard.press('Space')
  await page.getByRole('menu').getByRole('menuitemradio', { name: 'Closed' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('maya is working on it')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(card(column(page, 'In Progress'), HELD.id)).toBeVisible()
})

test('keys go through the board and move a card', async ({ page, openDemo }) => {
  await openBoard(page, openDemo)
  await expect(card(page, TIDE.id)).toBeVisible()
  // Nothing is highlighted yet, so the first key goes to the first card.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(card(column(page, 'In Progress'), TIDE.id)).toBeVisible()
  // The highlight goes along, so the next key moves the same card.
  await page.keyboard.press('Shift+ArrowLeft')
  await expect(card(column(page, 'Open'), TIDE.id)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('complementary', { name: 'Open issue' })).toContainText(TIDE.title)
})

test('putting off asks until when', async ({ page, openDemo }) => {
  await openBoard(page, openDemo, { issues: 0 })
  await page.setViewportSize({ width: 2000, height: 900 })
  await drag(page, card(page, TIDE.id), column(page, 'Deferred'))
  const menu = page.getByRole('menu')
  await expect(menu).toContainText('Defer until')
  await menu.getByRole('menuitemradio', { name: /^Tomorrow/ }).click()
  await expect(card(column(page, 'Deferred'), TIDE.id)).toBeVisible()
})

test('columns by plan: a move changes the plan, and paused work keeps its mark', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 2000, height: 900 })
  await openBoard(page, openDemo)
  await chooseColumns(page, 'Plan')
  await expect(column(page, 'No plan')).toBeVisible()
  await showBlocked(page)
  const paused = card(page, 'harbor-c0e')
  await expect(paused).toContainText('Paused')
  await drag(page, paused, column(page, 'Wind warnings'))
  await expect(card(column(page, 'Wind warnings'), 'harbor-c0e')).toContainText('Paused')
  await expect(page.getByText('harbor-c0e: now part of the plan Wind warnings')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(card(column(page, 'Upgrade postgres'), 'harbor-c0e')).toBeVisible()
})

test('columns by assignee and by priority are kept, and a column can be folded', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 2000, height: 900 })
  await openBoard(page, openDemo)
  await chooseColumns(page, 'Assignee')
  await drag(page, card(page, TIDE.id), column(page, 'priya'))
  await expect(card(column(page, 'priya'), TIDE.id)).toBeVisible()
  await page.getByRole('button', { name: 'Fold priya' }).click()
  await expect(page.getByRole('button', { name: /^Unfold priya/ })).toBeVisible()
  await expect(card(page, TIDE.id)).toHaveCount(0)

  await page.reload()
  await openView(page, 'Board')
  await expect(page.getByRole('button', { name: 'Columns: Assignee' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Unfold priya/ })).toBeVisible()
  await chooseColumns(page, 'Priority')
  await expect(column(page, 'P0 Critical')).toBeVisible()
})

test('ticked cards move together after a review', async ({ page, openDemo }) => {
  await openBoard(page, openDemo)
  for (const id of [TIDE.id, 'harbor-h1w']) await card(page, id).click({ modifiers: ['ControlOrMeta'] })
  await drag(page, card(page, TIDE.id), column(page, 'Blocked'))
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('2 issues will change')
})

test('the card of a workflow run stands for its steps in the column', async ({ page, openDemo }) => {
  await openBoard(page, openDemo, { runs: 1 })
  const open = column(page, 'Open')
  const run = open.locator('[data-run-row]')
  await run.scrollIntoViewIfNeeded()
  await expect(run).toContainText(/Workflow, \d issues here/)
  await expect(open.locator('[data-board-card^="harbor-mol-1-"]')).toHaveCount(0)
  await run.click()
  await expect(open.locator('[data-board-card^="harbor-mol-1-"]').first()).toBeVisible()
  await run.click()
  await drag(page, run, column(page, 'In Progress'))
  await expect(page.getByRole('dialog')).toContainText(/\d issues will change/)
})

test('the search and the filters of the list apply, and an open issue stands next to the board', async ({ page, openDemo }) => {
  await openBoard(page, openDemo)
  await page.getByPlaceholder('Search…').fill('tide')
  await expect(page.locator('[data-board-card]')).toHaveCount(2)
  await card(page, TIDE.id).click()
  const panel = page.getByRole('complementary', { name: 'Open issue' })
  await expect(panel.getByRole('heading', { name: TIDE.title })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
})

test('managers do not see the tab at first, and the command palette still opens it', async ({ page, openDemo }) => {
  await openDemo()
  await page.evaluate(() => localStorage.setItem('beadspec:module-settings', JSON.stringify({ preset: 'pm', enableGitCodeViews: false })))
  await page.reload()
  const navigation = page.getByRole('navigation', { name: 'Main views' })
  await expect(navigation.getByRole('button', { name: 'Progress', exact: true })).toBeVisible()
  await expect(navigation.getByRole('button', { name: 'Board', exact: true })).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+k')
  await typeText(page, 'kanban')
  await page.keyboard.press('Enter')
  await expect(column(page, 'Open')).toBeVisible()
})

test('10,000 issues draw only the cards on screen, and scrolling and moving stay quick', async ({ page, openDemo }) => {
  await openBoard(page, openDemo, { issues: 10_000 })
  const cards = page.locator('[data-board-card]')
  await expect(cards.first()).toBeVisible()
  expect(await cards.count()).toBeLessThan(120)

  const slowest = await page.evaluate(async () => {
    const body = document.querySelector('[data-board-column="open"] .overflow-y-auto')!
    let last = performance.now()
    let longest = 0
    for (let step = 0; step < 60; step++) {
      body.scrollTop += 400
      await new Promise(requestAnimationFrame)
      const now = performance.now()
      longest = Math.max(longest, now - last)
      last = now
    }
    return longest
  })
  // Generous, for a busy machine. Drawing every card would take many seconds.
  expect(slowest).toBeLessThan(400)
  expect(await cards.count()).toBeLessThan(120)
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the board is readable and accessible in ${theme}`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 1100, height: 720 })
    await openBoard(page, openDemo, { news: 'some', theme })
    await card(page, TIDE.id).click()
    await expect(page.getByRole('complementary', { name: 'Open issue' })).toBeVisible()
    // The open issue has its own tests.
    const board = 'section[aria-label="Board"]'
    expect((await auditRegionContrast(page, board)).failures).toEqual([])
    expect(await accessibilityProblems(page, board)).toEqual([])
  })
}
