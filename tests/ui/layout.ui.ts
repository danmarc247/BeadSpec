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
  await page.getByRole('button', { name: /^branch:main \(/ }).click()
  await page.getByRole('button', { name: /^branch:main\|.*exclusion constraint/ }).first().click()
  const panel = page.getByRole('dialog')
  await expect.poll(() => box(panel)).toMatchObject({ y: 0, height: 800 })
  await page.keyboard.press('Escape')

  await openView(page, 'Health')
  await openTab(page, 'Sessions')
  await page.getByRole('button', { name: /^reservations API/ }).click()
  await expect.poll(() => box(panel)).toMatchObject({ y: 0, height: 800 })
})

test('every memory namespace can be told apart', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Memory')
  const names = page.getByRole('complementary').getByRole('button')
  await expect(names.filter({ hasText: 'issue:harbor-9k2.2' }).first()).toBeVisible()
  const cutOff = await names.evaluateAll(all => all.filter(name => name.scrollWidth > name.clientWidth).map(name => name.textContent))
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
  await page.getByRole('dialog').getByRole('button', { name: /PM Mode/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close settings' }).click()
  await expect(row.getByText('audit', { exact: true })).toHaveCount(1)
})
