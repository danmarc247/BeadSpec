import { accessibilityProblems } from './accessibility'
import { auditRegionContrast } from './contrast'
import { ISSUE, expect, issueRow, openView, test, typeText } from './demo'

const notice = '[data-tour="changed-issues"]'

test('an issue that changed has a mark, and opening it takes the mark away', async ({ page, openDemo }) => {
  await openDemo({ news: 'some' })
  const row = issueRow(page, ISSUE.title)
  await expect(row).toContainText('2 new comments')
  await expect(issueRow(page, 'Show the berth number in the reservation email')).toContainText('Was Open')
  await expect(page.locator(notice)).toContainText('7 changed since you last looked')

  await row.click()
  await expect(page.getByRole('note', { name: 'Changes since your last look' })).toHaveText('Since you last looked: 2 new comments.')
  await expect(row).not.toContainText('2 new comments')
  await expect(page.locator(notice)).toContainText('6 changed since you last looked')
  // What was new stays on the page while it is open.
  await expect(page.getByRole('note', { name: 'Changes since your last look' })).toBeVisible()
})

test('the list can be limited to what changed, closed issues included', async ({ page, openDemo }) => {
  await openDemo({ news: 'some' })
  await expect(issueRow(page, 'Remove the legacy SOAP endpoint')).toHaveCount(0)
  await page.locator(notice).getByRole('button', { name: 'Show', exact: true }).click()
  const rows = page.locator('[data-issue-row]')
  await expect(rows).toHaveCount(7)
  await expect(issueRow(page, 'Remove the legacy SOAP endpoint')).toContainText('Was Open')

  // An issue that was opened is seen, and its row stays where it is.
  await issueRow(page, ISSUE.title).click()
  await expect(issueRow(page, ISSUE.title)).not.toContainText('new comments')
  await expect(rows).toHaveCount(7)
  await page.locator(notice).getByRole('button', { name: 'Show all' }).click()
  await expect(issueRow(page, 'Login redirect loops')).toBeVisible()
})

test('everything can be marked as seen, and that can be undone', async ({ page, openDemo }) => {
  await openDemo({ news: 'some' })
  await page.locator(notice).getByRole('button', { name: 'Mark all as seen' }).click()
  await expect(page.locator('[data-news]')).toHaveCount(0)
  await expect(page.locator(notice)).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator(notice)).toContainText('7 changed since you last looked')

  await page.keyboard.press('ControlOrMeta+k')
  await typeText(page, 'mark all changes')
  await page.keyboard.press('Enter')
  await expect(page.locator(notice)).toHaveCount(0)
})

test('plans have the same marks', async ({ page, openDemo }) => {
  await openDemo({ news: 'some' })
  await openView(page, 'OpenSpec')
  const plan = page.getByTestId('change-card').filter({ hasText: 'add-berth-reservations' }).first()
  await expect(plan.locator('[data-news]')).toHaveText('Text changed')
  await expect(page.getByText('3 changed since you last looked')).toBeVisible()
  await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
  await expect(page.getByRole('note', { name: 'Changes since your last look' })).toHaveText('Since you last looked: text changed.')
  await expect(page.locator('[data-news]', { hasText: 'Text changed' })).toHaveCount(0)
  // A plan counts as seen after it was on screen for a moment (LOOK_MS).
  await page.waitForTimeout(1_700)
  await page.getByRole('button', { name: 'Changes', exact: true }).click()
  await expect(page.getByText('2 changed since you last looked')).toBeVisible()
})

test('Progress says what happened since the last visit', async ({ page, openDemo }) => {
  await openDemo({ news: 'some' })
  await openView(page, 'Progress')
  const line = page.getByRole('region', { name: 'Since your last visit' })
  await expect(line).toContainText('Since your last visit, 3 hours ago:')
  await expect(line).toContainText('4 finished')
  await expect(line).toContainText('1 new')
  await line.getByRole('button', { name: 'Show items' }).click()
  await line.getByRole('button', { name: /Show the berth number/ }).click()
  await expect(page.getByRole('heading', { name: 'Show the berth number in the reservation email' })).toBeVisible()
})

test('Progress has no such line during the first visit, and a short one when nothing happened', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Progress')
  await expect(page.getByRole('region', { name: 'Working on now' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Since your last visit' })).toHaveCount(0)

  await openDemo({ news: 'quiet' })
  await openView(page, 'Progress')
  await expect(page.getByRole('region', { name: 'Since your last visit' })).toContainText('nothing was finished, started or added')
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the marks are readable and accessible in ${theme}`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 1100, height: 720 })
    await openDemo({ news: 'some', theme })
    await expect(issueRow(page, ISSUE.title)).toContainText('2 new comments')
    await issueRow(page, ISSUE.title).click()
    await expect(page.getByRole('note', { name: 'Changes since your last look' })).toBeVisible()
    expect((await auditRegionContrast(page)).failures).toEqual([])
    expect(await accessibilityProblems(page, notice)).toEqual([])

    await openView(page, 'Progress')
    const line = page.getByRole('region', { name: 'Since your last visit' })
    await line.getByRole('button', { name: 'Show items' }).click()
    expect((await auditRegionContrast(page, '[data-tour="progress-since-visit"]')).failures).toEqual([])
    expect(await accessibilityProblems(page, '[data-tour="progress-since-visit"]')).toEqual([])
  })
}
