import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { expect, openTab, openView, still, test } from './demo'

const pastTheEdge = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const SIZES = { 'a computer': { width: 1280, height: 800 }, 'a phone': { width: 390, height: 844 } }

for (const [name, viewport] of Object.entries(SIZES)) {
  test(`a remote city can be added, chosen and removed on ${name}`, async ({ page, openDemo }) => {
    await page.setViewportSize(viewport)
    await openDemo()
    await openView(page, 'Gas City')
    await openTab(page, 'Remote cities')
    await page.getByRole('button', { name: 'Saved contexts' }).click()
    await page.getByLabel('Sign-in').selectOption('Credential command')
    await page.getByLabel('Set certificate, server name or time limit').check()
    expect(await pastTheEdge(page)).toBe(0)
    expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])

    await page.getByRole('button', { name: 'Add a remote city…' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Another computer on the way can then pretend to be the city')
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('east')
    await dialog.getByRole('textbox', { name: 'Url' }).fill('https://east.example')
    await dialog.getByRole('checkbox', { name: /Insecure skip verify/ }).check()
    await dialog.getByRole('button', { name: 'Review…' }).click()
    await expect(dialog).toContainText('gc context add')
    await expect(dialog).toContainText('Cannot be undone')
    await still(page)
    expect(await accessibilityProblems(page)).toEqual([])
    await page.keyboard.press('Escape')

    for (const [button, command] of [['Make default…', 'gc context use staging'], ['Remove…', 'gc context remove staging']]) {
      await page.getByRole('button', { name: button }).click()
      await expect(dialog).toContainText(command)
      expect(await pastTheEdge(page)).toBe(0)
      await dialog.getByRole('button', { name: 'Cancel' }).click()
    }
  })
}
