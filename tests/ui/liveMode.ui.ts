import type { Page } from '@playwright/test'
import { ISSUE, THEMES, expect, issueRow, measureContrast, openView, test } from './demo'

const liveGroup = (page: Page) => page.locator('[data-tour="live-mode-toggle"]')
const liveToggle = (page: Page) => liveGroup(page).getByRole('button', { name: /^Live refresh:/ })
const cadenceTrigger = (page: Page) => liveGroup(page).getByRole('button', { name: /^Live refresh interval:/ })

for (const theme of THEMES) {
  test.describe(`Live Mode (${theme} theme)`, () => {
    test.beforeEach(async ({ page, openDemo }) => {
      await openDemo({ theme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(issueRow(page, ISSUE.title)).toBeVisible()
    })

    test('toggles on and off, persists cadence, and maintains WCAG >= 4.5:1 contrast', async ({ page, openDemo }) => {
      await expect(liveGroup(page)).toBeVisible()
      await expect(liveToggle(page)).toHaveAttribute('aria-pressed', 'false')

      // Check resting OFF contrast and minimum 24px hit target.
      expect(await measureContrast(liveToggle(page))).toBeGreaterThanOrEqual(4.5)
      const toggleBox = (await liveToggle(page).boundingBox())!
      expect(toggleBox.height).toBeGreaterThanOrEqual(24)

      // Toggle ON via click.
      await liveToggle(page).click()
      await expect(liveToggle(page)).toHaveAttribute('aria-pressed', 'true')
      await expect(cadenceTrigger(page)).toHaveText('5s')

      // Check active ON contrast in this theme.
      expect(await measureContrast(liveToggle(page))).toBeGreaterThanOrEqual(4.5)
      expect(await measureContrast(cadenceTrigger(page))).toBeGreaterThanOrEqual(4.5)

      // Open cadence popover with keyboard, move to 15s, and select.
      await cadenceTrigger(page).focus()
      await page.keyboard.press('Enter')
      const menu = page.getByRole('dialog', { name: 'Live refresh interval' })
      await expect(menu).toBeVisible()
      await expect(menu.getByText(/Updated (just now|\d+s ago)/)).toBeVisible()
      await expect(menu.getByRole('radio', { name: /Every 5 seconds/ })).toHaveAttribute('aria-checked', 'true')

      await page.keyboard.press('ArrowDown')
      await expect(menu.getByRole('radio', { name: /Every 15 seconds/ })).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(menu).toBeHidden()
      await expect(cadenceTrigger(page)).toHaveText('15s')
      await expect(cadenceTrigger(page)).toBeFocused()

      // Persists ON state and 15s cadence across reload.
      await openDemo({ theme })
      await expect(liveToggle(page)).toHaveAttribute('aria-pressed', 'true')
      await expect(cadenceTrigger(page)).toHaveText('15s')

      // Works across views (including OpenSpec).
      await openView(page, 'OpenSpec')
      await expect(page.getByText('add-berth-reservations').first()).toBeVisible()
      await expect(liveToggle(page)).toHaveAttribute('aria-pressed', 'true')

      // Toggle OFF via keyboard Space.
      await liveToggle(page).focus()
      await page.keyboard.press('Space')
      await expect(liveToggle(page)).toHaveAttribute('aria-pressed', 'false')
    })

    test('fits cleanly at 520px width without clipping or overlap', async ({ page }) => {
      await page.setViewportSize({ width: 520, height: 800 })
      await page.getByRole('button', { name: 'More views' }).click()
      await liveToggle(page).click()
      await expect(liveToggle(page)).toHaveAttribute('aria-pressed', 'true')

      const groupBox = (await liveGroup(page).boundingBox())!
      const refreshBox = (await page.getByRole('button', { name: 'Refresh', exact: true }).boundingBox())!
      expect(groupBox.x).toBeGreaterThanOrEqual(0)
      expect(groupBox.x + groupBox.width).toBeLessThanOrEqual(520)
      // Must not overlap RefreshButton.
      const horizontallyDisjoint =
        groupBox.x + groupBox.width <= refreshBox.x + 1 || refreshBox.x + refreshBox.width <= groupBox.x + 1
      const verticallyDisjoint =
        groupBox.y + groupBox.height <= refreshBox.y + 1 || refreshBox.y + refreshBox.height <= groupBox.y + 1
      expect(horizontallyDisjoint || verticallyDisjoint).toBe(true)

      // Cadence menu also fits inside 520px.
      await cadenceTrigger(page).click()
      const menuBox = (await page.getByRole('dialog', { name: 'Live refresh interval' }).boundingBox())!
      expect(menuBox.x).toBeGreaterThanOrEqual(0)
      expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(520)
      await page.keyboard.press('Escape')
      await expect(cadenceTrigger(page)).toBeFocused()
    })
  })
}
