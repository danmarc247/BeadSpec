import type { Page } from '@playwright/test'
import { expect, issueRow, ISSUE, mainNav, openView, test } from './demo'

const asked = (page: Page) => page.evaluate(() => window.__DEMO__!.calls.filter(call => /tracker/.test(call.command)).map(call => call.command))
const list = (page: Page) => page.getByRole('list', { name: 'Issues and beads' })
const details = (page: Page) => page.getByRole('complementary', { name: 'Details' })

for (const [tracker, name, key] of [
  ['linear', 'Linear', 'HAR-42'], ['jira', 'Jira', 'HRB-101'], ['github', 'GitHub', '#112'], ['gitlab', 'GitLab', '#21'],
] as const) {
  test(`${name} issues are paired with beads after one click`, async ({ page, openDemo }) => {
    await openDemo({ tracker })
    await openView(page, name)
    await expect(page.getByText(`Nothing was read from ${name} yet`)).toBeVisible()
    await expect(list(page).getByRole('button').first()).toContainText('Linked, not compared')
    await page.getByRole('button', { name: `Read from ${name}` }).click()
    await expect(page.getByRole('status').filter({ hasText: /^Read \d+ issues of/ })).toBeVisible()
    await list(page).getByRole('button', { name: new RegExp(key) }).click()
    await expect(details(page).getByRole('region', { name })).toContainText(key)
    await expect(details(page).getByRole('region', { name: 'This project' })).toBeVisible()
    await expect(details(page).getByRole('button', { name: `Open in ${name}` })).toBeVisible()
  })
}

test('nothing of a tracker is shown or asked while it is off', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Progress')
  await expect(page.locator('[data-tour="progress-main"]')).toContainText('Progress')
  await expect(page.locator('[data-tour="progress-tracker"]')).toHaveCount(0)
  await expect(mainNav(page).getByRole('button', { name: 'Linear' })).toHaveCount(0)
  expect(await asked(page)).toEqual([])
})

test('the dashboard shows the counts and leads to the mapping', async ({ page, openDemo }) => {
  await openDemo({ tracker: 'jira' })
  await openView(page, 'Progress')
  const widget = page.locator('[data-tour="progress-tracker"]')
  await expect(widget.getByText('Linked', { exact: true })).toBeVisible()
  await widget.getByRole('button', { name: 'Read from Jira' }).click()
  await expect(widget.getByText('Only in Jira')).toBeVisible()
  await widget.getByRole('button', { name: 'Show mapping' }).click()
  await expect(page.locator('[data-tour="tracker-main"]')).toBeVisible()
})

test('a bead shows its outside issue', async ({ page, openDemo }) => {
  await openDemo({ tracker: 'linear' })
  await issueRow(page, ISSUE.title).click()
  const card = page.getByRole('region', { name: 'Linear issue' })
  await expect(card).toContainText('HAR-42')
  await card.getByRole('button', { name: 'Read from Linear' }).click()
  await expect(card.getByRole('row', { name: /^Title/ })).toContainText('Reject overlapping reservations, also for the same skipper')
  await card.getByRole('button', { name: 'Show in mapping' }).click()
  await expect(details(page)).toContainText('harbor-9k2.2')
})

test('the keyboard is enough, with thousands of issues', async ({ page, openDemo }) => {
  await openDemo({ tracker: 'linear', trackerIssues: 5000 })
  await openView(page, 'Linear')
  await page.getByRole('button', { name: 'Read from Linear' }).press('Enter')
  await expect(page.getByText(/^Read 5,006 issues/)).toBeVisible()
  const rows = list(page).getByRole('button')
  expect(await rows.count()).toBeLessThan(60)

  await rows.first().focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-row="1"]')).toBeFocused()
  await expect(page.locator('[data-row="1"]')).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press('End')
  await expect(rows.last()).toBeFocused()
  await expect(rows.last()).toHaveAttribute('aria-current', 'true')
  await expect(details(page)).toContainText('Only in')
})

test('a tracker is never asked twice by itself', async ({ page, openDemo }) => {
  await page.clock.install()
  await openDemo({ tracker: 'github', trackerState: 'rate-limited' })
  await openView(page, 'GitHub')
  await page.getByRole('button', { name: 'Read from GitHub' }).click()
  await expect(page.getByRole('alert')).toContainText('Try again in 25 minutes.')
  await page.clock.runFor('30:00')
  expect((await asked(page)).filter(command => command === 'read_tracker_issues')).toHaveLength(1)
})

test('the setup leads to the mapping', async ({ page, openDemo }) => {
  await openDemo({ tracker: 'none', trackerState: 'no-token' })
  await openView(page, 'Progress')
  await page.getByRole('button', { name: 'Choose a tracker' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: 'None' }).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(dialog.getByRole('radio', { name: 'Jira' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await dialog.getByLabel('Address', { exact: true }).fill('harbor.jira.example')
  await dialog.getByLabel('Project key').fill('HRB')
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await expect(dialog.getByRole('alert')).toContainText('must start with https://')
  await dialog.getByLabel('Address', { exact: true }).fill('https://harbor.jira.example')
  await dialog.getByLabel('Token').fill('not-a-real-token')
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await dialog.getByRole('button', { name: 'Read from Jira' }).click()
  await dialog.getByRole('button', { name: 'Show the mapping' }).click()
  await expect(list(page).getByRole('button', { name: /HRB-101/ })).toBeVisible()
  const saved = await page.evaluate(() => JSON.stringify(window.localStorage))
  expect(saved).toContain('HRB')
  expect(saved).not.toContain('not-a-real-token')
})

test('fits a narrow window', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 520, height: 800 })
  await openDemo({ tracker: 'linear' })
  await openView(page, 'Linear')
  await page.getByRole('button', { name: 'Read from Linear' }).click()
  await list(page).getByRole('button', { name: /HAR-42/ }).click()
  await expect(details(page).getByRole('table')).toBeVisible()
  const overflow = await page.locator('[data-tour="tracker-main"]').evaluate(main =>
    [main, ...main.querySelectorAll('*')].filter(el => el.getBoundingClientRect().right > window.innerWidth + 1).length)
  expect(overflow).toBe(0)
})
