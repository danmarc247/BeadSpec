import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { expect, openTab, openView, still, test } from './demo'

const pastTheEdge = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

for (const [name, viewport] of Object.entries({ 'a computer': { width: 1280, height: 800 }, 'a phone': { width: 390, height: 844 } })) {
  test(`every Gas City command can be found and reviewed on ${name}`, async ({ page, openDemo }) => {
    await page.setViewportSize(viewport)
    await openDemo()
    await openView(page, 'Gas City')
    await openTab(page, 'All commands')
    await page.getByRole('searchbox', { name: /command/i }).fill('rig remove')
    await page.getByRole('button', { name: /gc rig remove/ }).click()
    await page.getByRole('textbox', { name: /^Name/ }).fill('harbor')
    await page.getByRole('button', { name: 'Review…' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('gc rig remove')
    await still(page)
    expect(await accessibilityProblems(page)).toEqual([])
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    expect(await pastTheEdge(page)).toBe(0)
  })
}

test('commands of the packs are in the list of their city', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Gas City')
  await openTab(page, 'All commands')
  await page.getByText('Pack “dolt”').click()
  await page.getByRole('button', { name: /gc dolt sync/ }).click()
  await page.getByRole('button', { name: 'Review…' }).click()
  await expect(page.getByRole('dialog')).toContainText('This runs a script of the pack')
})
