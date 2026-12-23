import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, openTab, test, workspaceTabs } from './demo'

const graph = (page: Page) => page.getByRole('group', { name: 'Dependency graph' })
const card = (page: Page, title: string) => graph(page).getByRole('button', { name: title })

test.beforeEach(async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await openTab(page, 'Dependencies')
  await expect(card(page, 'Add reservation table and migration')).toBeVisible()
})

test('every card is fully visible and nothing lies on top of one', async ({ page }) => {
  await expect(page.locator('.react-flow__minimap')).toHaveCount(0)
  const pane = (await graph(page).boundingBox())!
  for (const node of await page.locator('.react-flow__node-card').all()) {
    const box = (await node.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(pane.x)
    expect(box.x + box.width).toBeLessThanOrEqual(pane.x + pane.width)
    expect(box.y + box.height).toBeLessThanOrEqual(pane.y + pane.height)
  }
})

test('a graph that does not fit gets an overview below it', async ({ page }) => {
  // Picked by hand, so the graph stays although the pane is short.
  await page.getByRole('button', { name: 'Show as list' }).click()
  await page.getByRole('button', { name: 'Show as graph' }).click()
  await page.setViewportSize({ width: 1280, height: 640 })
  const overview = page.locator('.react-flow__minimap')
  await expect(overview).toBeVisible()
  const [map, pane] = [(await overview.boundingBox())!, (await graph(page).boundingBox())!]
  expect(map.y).toBeGreaterThanOrEqual(pane.y + pane.height)
})

test('the graph works with the keyboard alone', async ({ page }) => {
  await page.getByRole('button', { name: 'Show as list' }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Berth reservations v2', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(card(page, 'Add reservation table and migration')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Open 9k2.1 in a new tab' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(card(page, 'Reservation calendar view')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(workspaceTabs(page)).toHaveText(/Reservation calendar/)
})

test('focus moves the view to a card that is out of sight', async ({ page }) => {
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await card(page, 'Add reservation table and migration').focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  await expect(card(page, 'Email the skipper')).toBeFocused()
  await expect(card(page, 'Email the skipper')).toBeInViewport({ ratio: 0.99 })
})

test('a short pane starts with the list', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 560 })
  await expect(page.getByRole('region', { name: 'Needed first' })).toBeVisible()
  await expect(graph(page)).toHaveCount(0)
})

test('the list offers the same items', async ({ page }) => {
  await page.getByRole('button', { name: 'Show as list' }).click()
  await expect(graph(page)).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Can start after it' }).getByRole('listitem')).toHaveCount(2)
  await page.getByRole('region', { name: 'Needed first' }).getByRole('button', { name: /^Add reservation table/ }).press('Enter')
  await expect(workspaceTabs(page)).toHaveText(/Add reservation/)
})
