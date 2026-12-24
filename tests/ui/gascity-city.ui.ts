import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { expect, openView, still, test } from './demo'

const pastTheEdge = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const VIEWPORTS = Object.entries({ 'a computer': { width: 1280, height: 800 }, 'a phone': { width: 390, height: 844 } })

for (const [name, viewport] of VIEWPORTS) {
  test(`reloads the settings of a city after a question on ${name}`, async ({ page, openDemo }) => {
    await page.setViewportSize(viewport)
    await openDemo()
    await openView(page, 'Gas City')
    await page.getByRole('button', { name: 'Pause, stop or reload port-city' }).click()
    await page.getByRole('menuitem', { name: 'Reload settings…' }).press('Enter')
    const question = page.getByRole('dialog', { name: 'Reload the city settings' })
    await expect(question).toContainText('Changes something')
    await expect(question).toContainText('gc reload --soft')
    await still(page)
    expect(await accessibilityProblems(page)).toEqual([])
    expect(await pastTheEdge(page)).toBe(0)
    await question.getByRole('button', { name: 'Cancel' }).click()
    await expect(question).toBeHidden()
  })
}
