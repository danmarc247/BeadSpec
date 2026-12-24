import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { expect, openTab, openView, test, typeText } from './demo'

const dialog = (page: Page) => page.getByRole('dialog')
const preview = (page: Page) => dialog(page).getByRole('region', { name: 'Preview' })

async function openFormula(page: Page, name: string) {
  await openView(page, 'Health')
  await openTab(page, 'Formulas')
  await page.getByRole('button', { name: `Start ${name}` }).press('Enter')
}

test('a formula with values is filled in, previewed and started with the keyboard alone', async ({ page, openDemo }) => {
  await openDemo()
  await openFormula(page, 'berth-inspection')
  await expect(dialog(page).getByLabel('berth (required)')).toBeFocused()
  await expect(preview(page)).toContainText('still needs these values: berth')

  await typeText(page, 'a7')
  await expect(dialog(page).getByRole('alert')).toContainText('This does not have the format')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('A7')
  await expect(preview(page)).toContainText('Creates 7 issues')
  await expect(preview(page)).toContainText('Write the report within 14 days')

  await page.keyboard.press('Tab')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('30')
  await expect(preview(page)).toContainText('Write the report within 30 days')
  await page.keyboard.press('Enter')

  await expect(dialog(page)).toContainText('berth-inspection was started')
  await expect(dialog(page).getByRole('button', { name: 'Open it' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'berth-inspection' })).toBeVisible()
  // One row in the list, under the labels of this workspace.
  await expect(page.locator('[data-run-row]')).toContainText('berth-inspection')
})

test('closing the dialog keeps the values and gives the focus back', async ({ page, openDemo }) => {
  await openDemo()
  await openFormula(page, 'release-checklist')
  await dialog(page).getByLabel('version (required)').fill('2.4.0')
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Start release-checklist' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog(page).getByLabel('version (required)')).toHaveValue('2.4.0')
})

test('the form fits a narrow window and has no accessibility problems', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 720, height: 600 })
  await openDemo()
  await openFormula(page, 'berth-inspection')
  await dialog(page).getByLabel('days').fill('soon')
  await expect(dialog(page).getByText('Enter a whole number.')).toBeVisible()
  expect(await accessibilityProblems(page, '[role="dialog"]')).toEqual([])
  await expect(dialog(page).getByRole('button', { name: 'Create issues' })).toBeInViewport({ ratio: 1 })
  expect(await dialog(page).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
})
