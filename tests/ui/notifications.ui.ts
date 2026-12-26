import type { Page } from '@playwright/test'
import { ISSUE, THEMES, expect, issueRow, mainNav, measureContrast, openView, test } from './demo'

const bell = (page: Page) => page.locator('[data-tour="notifications"]')
// Live refreshes every five seconds, so the usual five-second limit is too short here.
test.describe.configure({ timeout: 60_000 })
const waitForLive = { timeout: 20_000 }

const message = (page: Page) => page.locator('[data-toast]')
const list = (page: Page) => page.getByRole('dialog', { name: 'Notifications' })
/** Closes issues like an agent on another computer does. */
const finish = (page: Page, ...ids: string[]) =>
  page.evaluate(all => all.forEach(id => window.__DEMO__!.project.setField(id, 'status', 'closed')), ids)
const isInside = async (page: Page, target: ReturnType<Page['locator']>) => {
  const box = (await target.boundingBox())!
  const { width, height } = page.viewportSize()!
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height
}

test('shows one finished issue in any view, leaves the focus alone, and opens it', async ({ page, openDemo }) => {
  await openDemo({ finished: 'single' })
  await expect(bell(page)).toHaveAccessibleName('Notifications')
  await openView(page, 'Memory')
  const focused = mainNav(page).getByRole('button', { name: 'Memory', exact: true })
  await focused.focus()
  await expect(message(page)).toContainText('Show the berth number in the reservation email', waitForLive)
  await expect(message(page)).toContainText('Issue finished by harbor/coder-1')
  await expect(focused).toBeFocused()
  await expect(bell(page)).toHaveAccessibleName('Notifications, 1 new')
  await message(page).getByRole('button', { name: 'Open' }).click()
  await expect(page.getByRole('heading', { name: 'Show the berth number in the reservation email' })).toBeVisible()
  await expect(bell(page)).toHaveAccessibleName('Notifications')
})

test('bundles a finished plan, and lists every issue for the keyboard', async ({ page, openDemo }) => {
  await openDemo({ finished: 'bundle' })
  await expect(message(page)).toHaveCount(1, waitForLive)
  await expect(message(page)).toContainText('6 issues finished in Berth reservations v2')
  await expect(message(page)).toContainText('All issues of this plan are finished')
  await message(page).getByRole('button', { name: 'Open list' }).press('Enter')
  const items = list(page).getByRole('list', { name: /^6 issues finished/ })
  await expect(items.getByRole('listitem')).toHaveCount(6)
  await expect(message(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(list(page)).toBeHidden()
  await expect(bell(page)).toBeFocused()
  await expect(bell(page)).toHaveAccessibleName('Notifications')
})

for (const view of ['All', 'OpenSpec']) {
  test(`tells about a plan that is archived while ${view} is open`, async ({ page, openDemo }) => {
    await openDemo({ finished: 'history' })
    if (view === 'OpenSpec') await openView(page, view)
    else await expect(issueRow(page, ISSUE.title)).toBeVisible()
    const loads = () => page.evaluate(() => window.__DEMO__!.calls.filter(call => call.command === 'list_change_summaries').length)
    // What is there first is not news.
    await expect.poll(loads, waitForLive).toBeGreaterThan(0)
    await page.waitForTimeout(500)
    await page.evaluate(() => {
      const plan = window.__DEMO__!.project.changes.find(change => change.name === 'wind-warnings')!
      plan.is_archived = true
    })
    await expect(message(page)).toContainText('Wind warnings', { timeout: 30_000 })
    await expect(message(page)).toContainText('Plan closed')
  })
}

test('explains itself in the help, which stays usable next to new messages', async ({ page, openDemo }) => {
  await openDemo({ finished: 'history' })
  await bell(page).click()
  await list(page).getByRole('button', { name: 'Help: Messages about finished work' }).click()
  const help = page.getByRole('complementary', { name: 'Help' })
  const heading = help.getByRole('heading', { name: 'Messages about finished work' })
  await expect(heading).toBeFocused()
  await expect(list(page)).toBeHidden()
  await page.waitForTimeout(500)
  await finish(page, 'harbor-r2k')
  await expect(message(page)).toContainText('Typo in the Dutch translation', waitForLive)
  await expect(heading).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(help).toBeHidden()
  await expect(message(page)).toBeVisible()
})

test('says nothing about issues closed in this window', async ({ page, openDemo }) => {
  await openDemo({ finished: 'history' })
  await issueRow(page, ISSUE.title).click()
  const live = () => page.evaluate(() => window.__DEMO__!.calls.filter(call => call.command === 'get_issue_revision').length)
  await expect.poll(live, waitForLive).toBeGreaterThan(1)
  await page.getByRole('button', { name: 'in progress', exact: true }).first().click()
  await page.getByRole('button', { name: 'closed', exact: true }).click()
  // Someone else is working on it, so this asks first.
  await page.getByRole('dialog').getByRole('button', { name: 'Close anyway' }).click()
  await expect.poll(() => page.evaluate(id => window.__DEMO__!.project.get(id).status, ISSUE.id)).toBe('closed')
  const before = await live()
  await expect.poll(live, waitForLive).toBeGreaterThan(before + 1)
  await expect(message(page).filter({ hasText: 'finished' })).toHaveCount(0)
  await expect(bell(page)).toHaveAccessibleName('Notifications, 2 new')
})

test('is quiet with Live off, says so, and starts from there when it is turned on', async ({ page, openDemo }) => {
  await openDemo()
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await expect(bell(page)).toHaveAccessibleName('Notifications, off while Live is off')
  await bell(page).press('Enter')
  await expect(list(page)).toContainText('Live is off, so nothing about finished work arrives.')
  await finish(page, 'harbor-e8m')
  await list(page).getByRole('button', { name: 'Turn on Live' }).click()
  await expect(list(page)).not.toContainText('Live is off')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(2_000)
  await finish(page, 'harbor-r2k')
  await expect(message(page)).toContainText('Typo in the Dutch translation', waitForLive)
  await expect(message(page)).not.toContainText('Export the daily manifest')
})

test('has one Notifications section in Settings, and it works', async ({ page, openDemo }) => {
  await openDemo({ finished: 'single' })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog')
  await settings.getByRole('button', { name: 'Notifications', exact: true }).click()
  await expect(settings.getByRole('heading', { name: 'Notifications' })).toHaveCount(1)
  await expect(settings.getByText('Task assigned')).toHaveCount(0)
  await settings.getByRole('switch', { name: 'Tell me when work is finished' }).click()
  await expect(settings.getByRole('switch', { name: 'Plans and specs' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(bell(page)).toHaveAccessibleName('Notifications, off')
  await expect.poll(() => page.evaluate(() => window.__DEMO__!.calls.filter(call => call.command === 'get_issue_revision').length), waitForLive).toBeGreaterThan(2)
  await expect(message(page)).toHaveCount(0)
})

test('handles 10,000 issues without extra calls', async ({ page, openDemo }) => {
  await openDemo({ issues: 10_000, finished: 'bundle' })
  await expect(message(page)).toContainText('6 issues finished', waitForLive)
  const commands = await page.evaluate(() => window.__DEMO__!.calls.map(call => call.command))
  expect(commands.filter(command => command === 'list_recent_events' || command === 'get_task_history')).toEqual([])
})

for (const theme of THEMES) {
  test(`fits a narrow window and reads well (${theme})`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 520, height: 800 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openDemo({ theme, finished: 'bundle' })
    await expect(message(page)).toBeVisible(waitForLive)
    expect(await message(page).evaluate(el => getComputedStyle(el).animationName)).toBe('none')
    expect(await isInside(page, message(page))).toBe(true)
    for (const text of ['6 issues finished in Berth reservations v2', 'All issues of this plan are finished', 'Open list']) {
      expect(await measureContrast(message(page).getByText(text)), text).toBeGreaterThanOrEqual(4.5)
    }
    expect(await measureContrast(bell(page).getByText('1'))).toBeGreaterThanOrEqual(4.5)
    await message(page).getByRole('button', { name: 'Open list' }).click()
    await expect(list(page)).toBeVisible()
    // The list is placed just after it is added to the page.
    await expect.poll(() => isInside(page, list(page))).toBe(true)
    for (const button of await list(page).getByRole('button').all()) {
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(24)
    }
    for (const text of ['less than a minute ago', 'Issue finished by harbor/coder-1', 'Clear']) {
      expect(await measureContrast(list(page).getByText(text).first()), text).toBeGreaterThanOrEqual(4.5)
    }
  })
}

test('leaves room for the status counts in the top bar at 1280 pixels', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openDemo({ finished: 'history' })
  const lastCount = page.getByRole('button', { name: /^Closed: \d+$/i })
  const counts = (await lastCount.boundingBox())!
  const next = (await page.getByLabel('Live refresh controls').boundingBox())!
  expect(counts.x + counts.width).toBeLessThanOrEqual(next.x)
  expect(Math.abs(counts.y + counts.height / 2 - (next.y + next.height / 2))).toBeLessThan(8)
})
