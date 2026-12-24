import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, mainNav, openTab, openView, test } from './demo'

const navTab = (page: Page, name: string) => mainNav(page).getByRole('button', { name, exact: true })
const hideWith = (page: Page) => page.getByRole('menuitem', { name: 'Hide this tab' })
const settings = (page: Page) => page.getByRole('dialog')
const openYourView = (page: Page) => page.getByRole('button', { name: 'Choose tabs' }).click()

test.describe('Switching tabs off and on', () => {
  test('a right click hides a tab, Undo brings it back, and a hidden one stays hidden after a reload', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'Focus')
    await navTab(page, 'Focus').click({ button: 'right' })
    await hideWith(page).click()
    await expect(navTab(page, 'Focus')).toHaveCount(0)
    await expect(navTab(page, 'Ready')).toHaveAttribute('aria-current', 'page')
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(navTab(page, 'Focus')).toHaveAttribute('aria-current', 'page')

    await navTab(page, 'Focus').click({ button: 'right' })
    await hideWith(page).click()
    await expect(navTab(page, 'Focus')).toHaveCount(0)
    await page.reload()
    await expect(navTab(page, 'Ready')).toBeVisible()
    await expect(navTab(page, 'Focus')).toHaveCount(0)
  })

  test('the keyboard alone hides a tab and takes it back', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'Progress')
    await navTab(page, 'Progress').focus()
    await page.keyboard.press('Shift+F10')
    await expect(hideWith(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(navTab(page, 'Progress')).toHaveCount(0)
    await expect(navTab(page, 'Health')).toBeFocused()
    await page.getByRole('button', { name: 'Undo', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(navTab(page, 'Progress')).toBeFocused()
  })

  test('the command palette opens a hidden tab, which can be shown again there', async ({ page, openDemo }) => {
    await openDemo()
    await openYourView(page)
    await settings(page).getByRole('switch', { name: 'Activity tab' }).click()
    await expect(settings(page).getByText('You changed some of the parts or tabs below.')).toBeVisible()
    await settings(page).getByRole('button', { name: 'Close settings' }).click()
    await expect(navTab(page, 'Activity')).toHaveCount(0)

    await page.keyboard.press('ControlOrMeta+k')
    await page.keyboard.type('what happened')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('note')).toContainText('You hid this tab.')
    await page.getByRole('button', { name: 'Show it again' }).click()
    await expect(page.getByRole('note')).toHaveCount(0)
    await openView(page, 'All')
    await expect(navTab(page, 'Activity')).toBeVisible()
  })

  test('Needs you leaves its count at the bell', async ({ page, openDemo }) => {
    await openDemo()
    await expect(mainNav(page).getByRole('button', { name: /^Needs you, \d+ items/ })).toBeVisible()
    await mainNav(page).getByRole('button', { name: /^Needs you/ }).click({ button: 'right' })
    await hideWith(page).click()
    await page.getByRole('button', { name: /^Notifications.*\d+ items need you/ }).click()
    await page.getByRole('button', { name: 'Open Needs you' }).click()
    await expect(page.getByRole('note')).toContainText('You hid this tab.')
  })

  test('tabs in an issue and in Health have the same menu, and Details stay', async ({ page, openDemo }) => {
    await openDemo()
    await issueRow(page, ISSUE.title).click()
    await openTab(page, 'Impact')
    await page.getByRole('tab', { name: 'Impact' }).click({ button: 'right' })
    await hideWith(page).click()
    await expect(page.getByRole('tab', { name: 'Impact' })).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true')
    await page.getByRole('tab', { name: 'Details' }).click({ button: 'right' })
    await expect(page.getByRole('menuitem', { name: /Hide this tab/ })).toContainText('This tab always stays.')
    await page.keyboard.press('Escape')

    await openView(page, 'Health')
    await page.getByRole('tab', { name: 'Checks' }).click({ button: 'right' })
    await hideWith(page).click()
    await expect(page.getByRole('tab', { name: 'Worker findings' })).toHaveAttribute('aria-selected', 'true')
  })
})
