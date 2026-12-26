import type { Locator, Page } from '@playwright/test'
import { expect, issueRow, still, test, workspaceTabs } from './demo'

const WRITE = 'Reject overlapping reservations at write time'
const PLAN = 'Berth reservations v2'
const TIDE = 'Tide table import drops the last row of each file'
const WEATHER = 'Weather provider client with retry and backoff'

const panes = (page: Page) => page.getByRole('group', { name: /^(Active pane|Pane|Open items)$/ })
const tab = (page: Page, title: string) => workspaceTabs(page).filter({ hasText: title })
const tabButton = (page: Page, title: string) => tab(page, title).locator('button[title]')
const titles = (pane: Locator) => pane.getByRole('list', { name: 'Tabs' }).getByRole('listitem').locator('button[title] span.truncate').allTextContents()
const layout = async (page: Page) => Promise.all((await panes(page).all()).map(titles))
const expectLayout = (page: Page, expected: string[][]) => expect.poll(() => layout(page)).toEqual(expected)

async function box(target: Locator) {
  const found = await target.boundingBox()
  if (!found) throw new Error('not on the page')
  return found
}

type Point = { x: number; y: number }
/** A place in a pane or a tab, from 0 to 1 in both directions. */
async function at(target: Locator, right: number, down: number): Promise<Point> {
  const { x, y, width, height } = await box(target)
  return { x: x + width * right, y: y + height * down }
}

async function lift(page: Page, title: string, to: Point) {
  const from = await at(tab(page, title), 0.3, 0.5)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 8, from.y, { steps: 2 })
  await page.mouse.move(to.x, to.y, { steps: 8 })
  // The target is worked out in the frame after the last move.
  await page.waitForTimeout(100)
}

async function drag(page: Page, title: string, to: Point) {
  await lift(page, title, to)
  await page.mouse.up()
  // The copy under the pointer flies to its place first.
  await expect(page.locator('button[title]').filter({ hasText: title })).toHaveCount(1)
  await still(page)
}

async function open(page: Page, title: string, { pin = true } = {}) {
  await issueRow(page, title).click()
  await expect(tab(page, title)).toBeVisible()
  if (pin) await tabButton(page, title).dblclick()
}

/** One list of tabs per pane, side by side. */
async function openPanes(page: Page, ...lists: string[][]) {
  for (const [index, list] of lists.entries()) {
    if (index > 0) {
      await tabButton(page, lists[index - 1][0]).click({ button: 'right' })
      await page.getByRole('button', { name: 'Split Right' }).click()
      await page.getByText('Where do you want to start?').click()
    }
    for (const title of list) await open(page, title)
  }
  await expectLayout(page, lists)
}

/** Free space of the tab bar, right of the last tab. */
const endOfBar = async (page: Page, last: string) => {
  const { x, y, width, height } = await box(tab(page, last))
  return { x: x + width + 40, y: y + height / 2 }
}
/** The gap in front of a tab. */
const before = async (page: Page, title: string) => {
  const { x, y, height } = await box(tab(page, title))
  return { x: x - 4, y: y + height / 2 }
}
const edges = (page: Page) => page.locator('.border-dashed.pointer-events-auto')

test.beforeEach(async ({ openDemo }) => { await openDemo() })

test('a tab dropped on the bar of another pane goes to its end, also after a reload', async ({ page }) => {
  // Two split panes with two long tabs need enough width to leave free space on the right tab bar.
  await page.setViewportSize({ width: 1700, height: 720 })
  await openPanes(page, [WRITE, PLAN], [TIDE, WEATHER])
  await drag(page, WRITE, await endOfBar(page, WEATHER))
  const moved = [[PLAN], [TIDE, WEATHER, WRITE]]
  await expectLayout(page, moved)
  await expect(tabButton(page, WRITE)).toHaveAttribute('aria-current', 'true')
  await page.waitForTimeout(1000) // the layout is saved with a delay
  await page.reload()
  await expectLayout(page, moved)
})

test('a tab dropped between two tabs of another pane goes there', async ({ page }) => {
  await openPanes(page, [WRITE, PLAN], [TIDE, WEATHER])
  await drag(page, WRITE, await before(page, WEATHER))
  await expectLayout(page, [[PLAN], [TIDE, WRITE, WEATHER]])
})

test('a pane closes with its last tab', async ({ page }) => {
  await openPanes(page, [WRITE], [TIDE])
  const { width } = await box(panes(page).last())
  await drag(page, WRITE, await endOfBar(page, TIDE))
  await expectLayout(page, [[TIDE, WRITE]])
  expect((await box(panes(page))).width).toBeGreaterThan(width * 1.8)
})

for (const [edge, x, y] of [['right', 0.95, 0.5], ['bottom', 0.5, 0.95], ['left', 0.05, 0.5], ['top', 0.5, 0.12]] as const) {
  test(`a tab dropped at the ${edge} edge gets a pane of its own there`, async ({ page }) => {
    await openPanes(page, [WRITE, PLAN], [TIDE])
    const target = panes(page).last()
    await drag(page, WRITE, await at(target, x, y))
    const isFirst = edge === 'left' || edge === 'top'
    await expectLayout(page, [[PLAN], ...isFirst ? [[WRITE], [TIDE]] : [[TIDE], [WRITE]]])
    const [first, second] = [await box(panes(page).nth(1)), await box(panes(page).nth(2))]
    const isRow = edge === 'left' || edge === 'right'
    expect(isRow ? first.y === second.y && first.x < second.x : first.x === second.x && first.y < second.y).toBe(true)
    expect(Math.abs(isRow ? first.width - second.width : first.height - second.height)).toBeLessThan(3)
  })
}

test('a preview tab is kept once it is dragged to another pane', async ({ page }) => {
  await openPanes(page, [WRITE], [TIDE])
  await open(page, WEATHER, { pin: false })
  await expect(tabButton(page, WEATHER)).toHaveClass(/italic/)
  await drag(page, WEATHER, await endOfBar(page, WRITE))
  await expectLayout(page, [[WRITE, WEATHER], [TIDE]])
  await expect(tabButton(page, WEATHER)).not.toHaveClass(/italic/)
})

test('a tab dropped outside every pane, or in the middle of one, stays where it was', async ({ page }) => {
  const lists = [[WRITE, PLAN], [TIDE, WEATHER]]
  await openPanes(page, ...lists)
  const places: Record<string, Point> = {
    'the issue list': { x: 200, y: 600 },
    'the top of the window': { x: 900, y: 4 },
    'the middle of the other pane': await at(panes(page).last(), 0.5, 0.5),
  }
  for (const [name, place] of Object.entries(places)) {
    await drag(page, WRITE, place)
    await expect(edges(page)).toHaveCount(0)
    expect(await layout(page), name).toEqual(lists)
  }
})

test('Escape ends the drag, and the drop areas go away', async ({ page }) => {
  const lists = [[WRITE, PLAN], [TIDE]]
  await openPanes(page, ...lists)
  await lift(page, WRITE, await at(panes(page).last(), 0.95, 0.5))
  await expect(edges(page).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(edges(page)).toHaveCount(0)
  await page.mouse.up()
  await expectLayout(page, lists)
})

test('tabs change places within their pane', async ({ page }) => {
  await openPanes(page, [WRITE, PLAN, TIDE])
  await drag(page, WRITE, await at(tab(page, PLAN), 0.7, 0.5))
  await expectLayout(page, [[PLAN, WRITE, TIDE]])
  await drag(page, TIDE, await at(tab(page, PLAN), 0.3, 0.5))
  await expectLayout(page, [[TIDE, PLAN, WRITE]])
  await drag(page, TIDE, await before(page, WRITE))
  await expectLayout(page, [[PLAN, TIDE, WRITE]])
  await drag(page, PLAN, await endOfBar(page, WRITE))
  await expectLayout(page, [[TIDE, WRITE, PLAN]])
})
