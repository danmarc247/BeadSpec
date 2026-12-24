import type { Page } from '@playwright/test'
import { expect, issueRow, ISSUE, mainNav, openView, test } from './demo'

const help = (page: Page) => page.getByRole('complementary', { name: 'Help' })
const helpButton = (page: Page) => page.getByRole('button', { name: 'Help', exact: true })
const topic = (page: Page, name: string) => help(page).getByRole('heading', { level: 2, name })

test('help opens next to the work and leaves it usable', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await page.keyboard.press('F1')
  await expect(topic(page, 'The issue list')).toBeFocused()

  // Side by side: the app ends where the help begins.
  const sheet = (await help(page).boundingBox())!
  const settings = (await page.getByRole('button', { name: 'Settings' }).boundingBox())!
  expect(settings.x + settings.width).toBeLessThanOrEqual(sheet.x)

  await openView(page, 'Focus')
  await help(page).getByRole('button', { name: /^Help for this view/ }).click()
  await expect(topic(page, 'Focus: your own issues')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(help(page)).toBeHidden()
})

test('help can be searched and read with the keyboard alone', async ({ page, openDemo }) => {
  await openDemo()
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await page.keyboard.press('Shift+?')
  await expect(help(page)).toBeVisible()
  await page.keyboard.press('Shift+Tab')
  await expect(help(page).getByRole('searchbox', { name: 'Search the help' })).toBeFocused()
  await page.keyboard.type('what is an epic?')
  await expect(help(page).getByRole('status')).toHaveText(/result/)
  await page.keyboard.press('Enter')
  await expect(topic(page, 'What is an epic?')).toBeFocused()
  await help(page).getByRole('button', { name: 'Back' }).press('Enter')
  await expect(help(page).getByRole('searchbox')).toBeFocused()
  // The first Escape empties the search, the second closes the help.
  await page.keyboard.press('Escape')
  await expect(help(page).getByRole('searchbox')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(help(page)).toBeHidden()
})

test('the command palette hands the focus to the shortcut list', async ({ page, openDemo }) => {
  await openDemo()
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await page.getByRole('dialog').getByRole('combobox').fill('Keyboard shortcuts')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(topic(page, 'Keyboard shortcuts')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(helpButton(page)).toBeFocused()
})

test('in a narrow window the help lies over the app and fits', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 480, height: 700 })
  await openDemo()
  const more = page.getByRole('button', { name: 'More views' })
  await more.click()
  await helpButton(page).click()
  await expect(help(page)).toBeVisible()
  const box = (await help(page).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(480)
  const overflow = await help(page).evaluate(element => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await help(page).getByRole('button', { name: 'Close help' }).click()
  await expect(help(page)).toBeHidden()
  await expect(more).toBeFocused()
})

test('managers read their own wording and find nothing about code', async ({ page, openDemo }) => {
  await page.addInitScript(() => localStorage.setItem('beadspec:module-settings', JSON.stringify({ preset: 'pm', enableGitCodeViews: false })))
  await openDemo()
  await expect(mainNav(page)).toBeVisible()
  await page.keyboard.press('F1')
  await help(page).getByRole('button', { name: 'All topics' }).click()
  await expect(help(page).getByText('Gas City', { exact: true })).toBeVisible()
  await expect(help(page).getByText('GitNexus')).toHaveCount(0)
})
