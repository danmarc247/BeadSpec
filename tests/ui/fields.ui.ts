import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { ISSUE, expect, issueRow, test } from './demo'

/** Has texts, dates, an estimate and a reference. */
const FULL = { id: 'harbor-f2t', title: 'Rotate the webhook signing key without downtime' }
/** Has only a title. */
const BARE = 'Arrivals board loses its scroll position on refresh'

/** The row is below the visible part of the list. */
const openBare = async (page: Page) => {
  await page.getByLabel('Issues').getByPlaceholder(/Search/).fill('Arrivals board')
  await issueRow(page, BARE).click()
}
const detail = (page: Page) => page.locator('[data-issue-detail]')
const facts = (page: Page) => page.locator('[data-tour="issue-fields"]')
const add = async (page: Page, name: string) => {
  await facts(page).getByRole('button', { name: 'Add a field' }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

test('an empty field is added with the keyboard alone, and taken back', async ({ page, openDemo }) => {
  await openDemo()
  await openBare(page)
  await expect(detail(page).getByRole('region')).toHaveCount(1)
  await facts(page).getByRole('button', { name: 'Add a field' }).press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Due date' })).toBeFocused()
  await page.keyboard.type('est')
  await page.keyboard.press('Enter')
  await expect(facts(page).getByRole('textbox', { name: 'Estimate' })).toBeFocused()
  await page.keyboard.type('2h 15m')
  await page.keyboard.press('Enter')
  await expect(facts(page).getByRole('button', { name: 'Estimate: 2h 15m. Change' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(facts(page).getByRole('term')).toHaveCount(0)
})

test('texts have a section of their own as soon as there is something in them', async ({ page, openDemo }) => {
  await openDemo()
  await openBare(page)
  await add(page, 'Acceptance criteria')
  const field = page.getByRole('textbox', { name: 'Acceptance criteria, markdown source' })
  await expect(field).toBeFocused()
  await page.keyboard.type('- [ ] The board stays where it was')
  await page.keyboard.press('ControlOrMeta+Enter')
  const section = detail(page).getByRole('region', { name: 'Acceptance criteria' })
  await expect(section.getByRole('listitem')).toHaveText('The board stays where it was')
  await expect(section.getByRole('button', { name: 'Edit acceptance criteria' })).toBeFocused()

  await add(page, 'Design')
  await page.keyboard.press('Escape')
  await expect(detail(page).getByRole('region', { name: 'Design' })).toHaveCount(0)
})

test('a due date is chosen, changed and removed', async ({ page, openDemo }) => {
  await openDemo()
  await openBare(page)
  await add(page, 'Due date')
  const choices = page.getByRole('dialog', { name: 'Due date' })
  await choices.getByLabel('Another day').fill('2020-02-03')
  await choices.getByRole('button', { name: 'Set', exact: true }).click()
  const due = facts(page).getByRole('button', { name: /^Due date:/ })
  await expect(due).toContainText('Feb 3, 2020')
  await expect(due).toContainText('overdue')
  await due.click()
  await choices.getByRole('button', { name: 'Remove the due date' }).click()
  await expect(due).toHaveCount(0)
  await expect(facts(page).getByRole('button', { name: 'Add a field' })).toBeFocused()
})

test('put off and brought back', async ({ page, openDemo }) => {
  await openDemo()
  await openBare(page)
  await add(page, 'Put off until')
  await page.getByRole('dialog', { name: 'Put off until' }).getByRole('button', { name: /^Next Monday/ }).click()
  await expect(detail(page).getByRole('button', { name: /Put off|Deferred/ }).first()).toBeVisible()
  await facts(page).getByRole('button', { name: /^Put off until:/ }).click()
  await page.getByRole('button', { name: 'Bring back now' }).click()
  await expect(facts(page).getByRole('button', { name: /^Put off until:/ })).toHaveCount(0)
})

test('another issue is linked, opened and unlinked', async ({ page, openDemo }) => {
  await openDemo()
  await openBare(page)
  await add(page, 'Waits for')
  const picker = page.getByRole('dialog', { name: 'Choose the issue that has to be done first' })
  await expect(picker.getByRole('textbox')).toBeFocused()
  await page.keyboard.type('manifest')
  await picker.getByRole('button', { name: /Export the daily manifest/ }).click()
  await expect(facts(page).getByRole('term')).toHaveText('Waits for')
  await facts(page).getByRole('button', { name: 'Remove the link to harbor-e8m' }).click()
  await expect(facts(page).getByRole('term')).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).last().click()
  await facts(page).getByRole('button', { name: 'Export the daily manifest as CSV' }).click()
  await expect(page.getByRole('heading', { name: 'Export the daily manifest as CSV' })).toBeVisible()
  await expect(facts(page).getByRole('term')).toHaveText('Needed by')
})

test('a text that somebody else changed is not overwritten, and both versions can be merged', async ({ page, openDemo }) => {
  await openDemo({ edits: 'conflict' })
  await issueRow(page, FULL.title).click()
  await detail(page).getByRole('button', { name: 'Edit design' }).click()
  const field = page.getByRole('textbox', { name: 'Design, markdown source' })
  await field.fill('Keep three keys at the same time.')
  await page.keyboard.press('ControlOrMeta+Enter')
  const alert = detail(page).getByRole('alert')
  await expect(alert).toContainText('Nothing was overwritten')
  const other = detail(page).getByRole('group', { name: 'The other version' })
  await expect(other).toContainText('Checked with the harbour office on Monday.')
  await expect(field).toHaveValue('Keep three keys at the same time.')

  // A reload loses neither of them.
  await page.getByRole('button', { name: 'Merge by hand' }).click()
  await expect(alert).toHaveCount(0)
  await expect(other).toBeVisible()
  await field.fill('Keep three keys at the same time.\n\nChecked with the harbour office on Monday.')
  await detail(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(field).toHaveCount(0)
  await expect(detail(page).getByRole('region', { name: 'Design' })).toContainText('three keys')
})

test('a date that somebody else changed shows both, and one is taken', async ({ page, openDemo }) => {
  await openDemo({ edits: 'conflict' })
  await issueRow(page, FULL.title).click()
  await facts(page).getByRole('button', { name: /^Due date:/ }).click()
  await page.getByRole('dialog', { name: 'Due date' }).getByRole('button', { name: /^In two weeks/ }).click()
  const alert = facts(page).getByRole('alert')
  await expect(alert).toContainText(/You entered: .+ Now in the issue: /)
  await alert.getByRole('button', { name: 'Use mine' }).click()
  await expect(alert).toHaveCount(0)
  await expect(facts(page).getByRole('button', { name: /^Due date:/ })).toContainText('in 14 days')
})

for (const theme of ['oled', 'dark', 'light', 'cream'] as const) {
  test(`the fields fit and are readable in ${theme}`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 800 })
    await openDemo({ theme, edits: 'conflict' })
    await issueRow(page, FULL.title).click()
    await expect(facts(page).getByRole('term')).toHaveCount(3)
    await detail(page).getByRole('button', { name: 'Edit notes' }).click()
    await page.getByRole('textbox', { name: 'Notes, markdown source' }).fill('Not on the first of the month.')
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(detail(page).getByRole('group', { name: 'The other version' })).toBeVisible()
    expect(await detail(page).evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
    expect((await auditRegionContrast(page, '[data-issue-detail]')).failures).toEqual([])
  })
}

test('the parent and the dependencies of a sample issue are shown', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await expect(facts(page).getByRole('term')).toHaveText(['Due date', 'Estimate', 'Part of', 'Waits for', 'Needed by'])
  await expect(facts(page).getByRole('button', { name: 'Berth reservations v2' })).toBeVisible()
})
