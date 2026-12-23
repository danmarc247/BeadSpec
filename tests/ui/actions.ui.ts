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
