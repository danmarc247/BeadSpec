import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { expect, issueRow, openView, test } from './demo'

const LATE = 'Login redirect loops when the session cookie is expired'
const needs = (page: Page) => page.locator('[data-tour="needs-you-list"] [data-need]').filter({ hasText: LATE })

test('the list says what is overdue and can be filtered by due dates with the keyboard', async ({ page, openDemo }) => {
  await openDemo()
  await expect(issueRow(page, LATE)).toContainText('2 days overdue')
  await page.getByRole('button', { name: 'Due', exact: true }).press('Enter')
  await page.getByRole('checkbox', { name: /^Overdue/ }).press('Space')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-issue-row]')).toHaveCount(1)
  await expect(issueRow(page, LATE)).toBeVisible()
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(issueRow(page, 'Reject overlapping reservations')).toContainText(/Due [A-Z]/)
})

test('an overdue issue leaves Needs you with a new date, and comes back with Undo', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Needs you')
  await needs(page).click()
  await page.getByRole('button', { name: 'New due date…' }).click()
  await page.getByRole('dialog', { name: 'New due date' }).getByRole('button', { name: /^In two weeks/ }).click()
  await expect(needs(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(needs(page)).toHaveCount(1)
})

for (const theme of ['oled', 'dark', 'light', 'cream'] as const) {
  test(`due dates fit and are readable in ${theme}`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 800 })
    await openDemo({ theme })
    await expect(issueRow(page, LATE)).toContainText('2 days overdue')
    expect((await auditRegionContrast(page, '[data-issue-row="harbor-7qa"]')).failures).toEqual([])
    await openView(page, 'Progress')
    const due = page.locator('[data-tour="progress-due"]')
    await expect(due.getByRole('listitem').first()).toContainText('2 days overdue. In Progress.')
    expect((await auditRegionContrast(page, '[data-tour="progress-due"]')).failures).toEqual([])
    expect(await due.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  })
}
