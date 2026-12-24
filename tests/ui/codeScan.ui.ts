import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { expect, ISSUE, issueRow, test } from './demo'

const REGION = '[data-tour="code-scan"]'
const scan = (page: Page) => page.locator(REGION)
const button = (page: Page, name: string | RegExp) => scan(page).getByRole('button', { name })
const check = (page: Page, name: string | RegExp) => scan(page).getByRole('checkbox', { name })
const count = (page: Page) => scan(page).locator('[data-tour="view-filters"] span[aria-hidden]').first()

const open = async (page: Page) => {
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('code scan')
  await page.keyboard.press('Enter')
  await expect(scan(page)).toBeVisible()
}

test('findings become issues once, with the keyboard alone', async ({ page, openDemo }) => {
  await openDemo()
  await open(page)
  await button(page, 'Choose a file…').press('Enter')
  // One of the six has an issue already.
  await expect(count(page)).toHaveText('5 of 6 findings')

  await check(page, /^Rule js\/sql-injection/).focus()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(check(page, /^src\/reports\/export\.ts, 18|^src\/reservations\/search\.ts, 42/)
    .and(page.locator(':focus'))).toHaveCount(1)
  await page.keyboard.press('Space')
  await button(page, 'Create 1 issue').press('Enter')
  await expect(scan(page)).toContainText('1 issue was created.')
  await expect(count(page)).toHaveText('4 of 6 findings')

  // The same file again.
  await button(page, 'Back').press('Enter')
  await button(page, 'Choose a file…').press('Enter')
  await expect(count(page)).toHaveText('4 of 6 findings')
  await button(page, 'Close').last().press('Enter')
  await expect(issueRow(page, 'This query string depends on a user-provided value')).toHaveCount(1)
})

test('Escape clears the search first, then closes the window', async ({ page, openDemo }) => {
  await openDemo()
  await open(page)
  await button(page, 'Find comments').click()
  const search = scan(page).getByRole('textbox', { name: 'Search findings' })
  await search.fill('berth')
  await expect(count(page)).toHaveText('1 of 3 findings')
  await page.keyboard.press('Escape')
  await expect(search).toHaveValue('')
  await expect(count(page)).toHaveText('3 of 3 findings')
  await button(page, /^Level/).click()
  await page.keyboard.press('Escape')
  await expect(scan(page)).toBeVisible()
  await expect(button(page, /^Level/)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(scan(page)).toHaveCount(0)
})

test('thousands of findings stay usable', async ({ page, openDemo }) => {
  await openDemo({ findings: 5000 })
  await open(page)
  await button(page, 'Choose a file…').click()
  await expect(count(page)).toHaveText('5,005 of 5,006 findings')
  // The rules start closed, and only the visible rows are in the page.
  expect(await scan(page).locator('[data-row]').count()).toBeLessThan(60)
  await check(page, /^Rule/).first().focus()
  await page.keyboard.press('End')
  await expect(scan(page).locator('[data-row]:focus')).toBeInViewport()
  await check(page, /^Select all/).check()
  await button(page, 'Create 5005 issues').click()
  await expect(scan(page)).toContainText('This creates 5005 issues, one for each finding.')
  await button(page, 'Cancel').click()
  await expect(button(page, 'Create 5005 issues')).toBeVisible()
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the import is readable in ${theme} and fits 720 px`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 600 })
    await openDemo({ theme })
    await open(page)
    const fits = () => scan(page).evaluate(element => element.scrollWidth <= element.clientWidth + 1)
    expect(await fits()).toBe(true)
    expect((await auditRegionContrast(page, REGION)).failures).toEqual([])
    await button(page, 'Choose a file…').click()
    await check(page, /^Rule js\/sql-injection/).check()
    await expect(button(page, 'Create 2 issues')).toBeInViewport({ ratio: 1 })
    expect(await fits()).toBe(true)
    expect((await auditRegionContrast(page, REGION)).failures).toEqual([])
  })
}

test('Quick Capture shows similar issues inside its small window', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 560, height: 320 })
  await openDemo({ window: 'quick-capture' })
  await page.getByRole('textbox').fill('Show tide times on the berth map')
  const similar = page.getByRole('region', { name: 'Similar issues' })
  await expect(similar.getByRole('button', { name: /^Show depth soundings on the berth map/ })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Create issue' })).toBeInViewport({ ratio: 1 })
  expect((await auditRegionContrast(page, 'body')).failures).toEqual([])
})
