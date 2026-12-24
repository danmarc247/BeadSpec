import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { ISSUE, THEMES, expect, issueRow, test, workspaceTabs } from './demo'

const FOURTH = 'Tide table import drops the last row'

test.beforeEach(async ({ page, openDemo }) => {
  await openDemo()
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
})

test('a new issue is written, created and opened with the keyboard alone', async ({ page }) => {
  const button = page.getByRole('button', { name: 'New issue' })
  await expect(button).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('n')
  const form = page.getByRole('dialog', { name: /^New issue/ })
  await expect(form.getByLabel('Title')).toBeFocused()
  await page.keyboard.type('Berth map shows the wrong pier')
  await page.keyboard.press('Escape')
  await expect(form).toBeHidden()

  await page.keyboard.press('n')
  await expect(form.getByLabel('Title')).toHaveValue('Berth map shows the wrong pier')
  await page.keyboard.press('Enter')
  const done = page.getByRole('dialog', { name: /was created/ })
  await expect(done.getByRole('button', { name: 'Open it' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Berth map shows the wrong pier' })).toBeVisible()
})

test('several issues are changed after a preview, and taken back with Ctrl+Z', async ({ page }) => {
  const row = page.locator(`[data-issue-row="${ISSUE.id}"]`)
  const before = await row.getByLabel(/^Priority/).getAttribute('aria-label')
  await issueRow(page, ISSUE.title).click({ modifiers: ['ControlOrMeta'] })
  await issueRow(page, FOURTH).click({ modifiers: ['ControlOrMeta'] })
  await page.keyboard.press('p')
  await page.keyboard.type('p1')
  await page.keyboard.press('Enter')
  const preview = page.getByRole('dialog', { name: /^Set priority to/ })
  await expect(preview).toContainText('2 issues will change')
  await expect(preview.getByRole('button', { name: 'Change 2 issues' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(preview).toBeHidden()
  await expect(row.getByLabel('Priority 1, high')).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.getByText('Undone: 2 issues.')).toBeVisible()
  await expect(row.getByLabel(before!)).toBeVisible()
})

test('the menu of a row opens at the pointer or with a key, and gives the focus back', async ({ page }) => {
  const row = page.locator(`[data-issue-row="${ISSUE.id}"]`)
  await row.click({ button: 'right' })
  const menu = page.getByRole('menu', { name: `Actions for ${ISSUE.id}` })
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  // The whole menu fits, also far down in the list.
  await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(workspaceTabs(page)).toHaveCount(0)

  await row.click()
  await row.focus()
  await page.keyboard.press('Shift+F10')
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(row).toBeFocused()
})

test('writing a comment from the palette lands in the comment field', async ({ page }) => {
  await issueRow(page, ISSUE.title).click()
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('write a comment')
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Add a comment')).toBeFocused()
  await expect(page.getByText('A comment cannot be changed or deleted after sending.')).toBeVisible()
})

for (const theme of THEMES) {
  test(`the palette, the form, the menu and the preview are readable (${theme})`, async ({ page, openDemo }) => {
    await openDemo({ theme })
    const readable = async (selector: string) => {
      const { checked, failures } = await auditRegionContrast(page, selector)
      expect(checked).toBeGreaterThan(3)
      expect(failures, selector).toEqual([])
    }
    await issueRow(page, ISSUE.title).click({ modifiers: ['ControlOrMeta'] })
    await issueRow(page, FOURTH).click({ modifiers: ['ControlOrMeta'] })
    await readable('[data-tour="bulk-actions"]')
    await page.keyboard.press('ControlOrMeta+k')
    await page.waitForTimeout(400)
    await readable('[data-tour="command-palette"]')
    await page.keyboard.press('Escape')
    await issueRow(page, FOURTH).click({ button: 'right' })
    await page.waitForTimeout(400)
    await readable('[role="menu"]')
    await page.getByRole('menuitem', { name: /^Set priority/ }).click()
    await page.getByRole('menuitemradio', { name: /Low/ }).click()
    await page.waitForTimeout(400)
    await readable('[data-tour="change-dialog"]')
    await page.keyboard.press('Escape')
    await page.keyboard.press('n')
    await page.waitForTimeout(400)
    await readable('[data-tour="new-issue"]')
  })
}

const menuOf = (page: Page, id: string) => page.getByRole('menu', { name: `Actions for ${id}` })
const openMenu = async (page: Page, id: string) => {
  await page.locator(`[data-issue-row="${id}"]`).click({ button: 'right' })
  await expect(menuOf(page, id).getByRole('menuitem').first()).toBeFocused()
  return menuOf(page, id)
}

test('an issue is deleted from its menu and comes back with Ctrl+Z', async ({ page }) => {
  await issueRow(page, ISSUE.title).click()
  await expect(workspaceTabs(page)).toHaveCount(1)
  const menu = await openMenu(page, ISSUE.id)
  await expect(menu.getByRole('menuitem').last()).toHaveText('Delete')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(page.getByText(`${ISSUE.id} deleted.`)).toBeVisible()
  await expect(issueRow(page, ISSUE.title)).toHaveCount(0)
  await expect(workspaceTabs(page)).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.getByText(`Undone: ${ISSUE.id} deleted.`)).toBeVisible()
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
})

test('Ctrl+Z goes back through a deletion and an older change of the same issue', async ({ page }) => {
  const priority = page.locator(`[data-issue-row="${ISSUE.id}"]`).getByLabel(/^Priority/)
  const before = (await priority.getAttribute('aria-label'))!
  await issueRow(page, ISSUE.title).click()
  await page.keyboard.press('p')
  // Not the lowest one, which would move the row out of the part of the list that is drawn.
  await page.keyboard.type('p1')
  await page.keyboard.press('Enter')
  await expect(priority).toHaveAttribute('aria-label', 'Priority 1, high')
  await (await openMenu(page, ISSUE.id)).getByRole('menuitem', { name: 'Delete' }).click()
  await expect(issueRow(page, ISSUE.title)).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(priority).toHaveAttribute('aria-label', 'Priority 1, high')
  await expect(page.getByText(`Undone: ${ISSUE.id} deleted.`)).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(priority).toHaveAttribute('aria-label', before)
})

test('several issues are deleted only after a question', async ({ page }) => {
  await issueRow(page, ISSUE.title).click({ modifiers: ['ControlOrMeta'] })
  await issueRow(page, FOURTH).click({ modifiers: ['ControlOrMeta'] })
  await page.locator(`[data-issue-row="${ISSUE.id}"]`).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  const question = page.getByRole('dialog', { name: 'Delete 2 issues?' })
  await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(question).toBeHidden()
  await expect(issueRow(page, FOURTH)).toBeVisible()
  await page.locator(`[data-issue-row="${ISSUE.id}"]`).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await question.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('2 issues deleted.')).toBeVisible()
  await expect(issueRow(page, FOURTH)).toHaveCount(0)
})

test('an issue is closed as a duplicate with the keyboard, and a note is added', async ({ page }) => {
  await (await openMenu(page, ISSUE.id)).getByRole('menuitem', { name: 'Connect to another issue' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate of…' }).click()
  const form = page.getByRole('dialog', { name: `${ISSUE.id}: Duplicate of` })
  await expect(form.getByRole('combobox', { name: 'Issue to keep' })).toBeFocused()
  await page.keyboard.type('tide table')
  await expect(form.getByRole('option', { name: FOURTH })).toBeVisible()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(form).toBeHidden()
  await expect(page.getByText(new RegExp(`${ISSUE.id} closed as a duplicate of`))).toBeVisible()

  await issueRow(page, FOURTH).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Add a note…' }).click()
  await page.keyboard.type('Ask the harbour office')
  await page.getByRole('button', { name: 'Add note' }).click()
  await issueRow(page, FOURTH).click()
  await expect(page.getByRole('region', { name: 'Notes' })).toContainText('Ask the harbour office')
})

for (const theme of ['oled', 'dark', 'light', 'cream']) {
  test(`the form and the question of an action are readable (${theme})`, async ({ page, openDemo }) => {
    await openDemo({ theme })
    await (await openMenu(page, ISSUE.id)).getByRole('menuitem', { name: 'Connect to another issue' }).click()
    expect((await auditRegionContrast(page, '[role=menu]')).failures).toEqual([])
    await page.getByRole('menuitem', { name: 'Related to…' }).click()
    await page.keyboard.type('tide')
    await expect(page.getByRole('option').first()).toBeVisible()
    expect((await auditRegionContrast(page, '[role=dialog]')).failures).toEqual([])
    await page.keyboard.press('Escape')
    await issueRow(page, ISSUE.title).click({ modifiers: ['ControlOrMeta'] })
    await issueRow(page, FOURTH).click({ modifiers: ['ControlOrMeta'] })
    await page.locator(`[data-issue-row="${ISSUE.id}"]`).click({ button: 'right' })
    expect((await auditRegionContrast(page, '[role=menu]')).failures).toEqual([])
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(page.getByRole('dialog', { name: 'Delete 2 issues?' })).toBeVisible()
    expect((await auditRegionContrast(page, '[role=dialog]')).failures).toEqual([])
  })
}

test.describe('in a narrow window', () => {
  test.use({ viewport: { width: 720, height: 560 } })

  test('the menu and the form of an open issue fit, and a deletion leads back to the list', async ({ page }) => {
    const list = page.getByRole('region', { name: 'Issues' })
    await issueRow(page, ISSUE.title).click()
    await expect(list).toBeHidden()
    const more = page.getByRole('button', { name: 'More actions' })
    await more.click()
    const menu = menuOf(page, ISSUE.id)
    await menu.getByRole('menuitem', { name: 'Connect to another issue' }).click()
    await page.getByRole('menuitem', { name: 'Duplicate of…' }).click()
    const form = page.getByRole('dialog', { name: `${ISSUE.id}: Duplicate of` })
    await page.keyboard.type('re')
    await expect(form.getByRole('option').first()).toBeVisible()
    await expect(form.getByRole('button', { name: 'Close as duplicate' })).toBeInViewport({ ratio: 1 })
    await form.getByRole('button', { name: 'Cancel' }).click()
    await expect(form).toBeHidden()

    await more.click()
    await page.keyboard.press('End')
    await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Enter')
    await expect(page.getByText(`${ISSUE.id} deleted.`)).toBeVisible()
    await expect(list).toBeVisible()
    await page.keyboard.press('ControlOrMeta+z')
    await expect(issueRow(page, ISSUE.title)).toBeVisible()
  })
})
