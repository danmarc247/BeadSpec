import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { auditRegionContrast } from './contrast'
import { expect, test } from './demo'

const THEMES = ['dark', 'oled', 'light', 'cream'] as const
const DENSITIES = ['compact', 'default', 'comfortable'] as const

const value = async (page: Page, token: string) => Number(await page.locator(`[data-token="${token}"] > span`).first().innerText())

for (const theme of THEMES) {
  test(`the design page is readable and fits in the ${theme} theme`, async ({ page, openDemo }) => {
    for (const density of DENSITIES) {
      await openDemo({ window: 'design', theme, density })
      await expect(page.getByRole('heading', { name: 'Icons' })).toBeAttached()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      const { checked, failures } = await auditRegionContrast(page, 'main')
      expect(checked).toBeGreaterThan(100)
      expect(failures, density).toEqual([])
    }
    expect(await accessibilityProblems(page, 'main')).toEqual([])
  })
}

test('the density changes the distances', async ({ page, openDemo }) => {
  await openDemo({ window: 'design' })
  for (const [density, section, control] of [['compact', 16, 28], ['default', 24, 32], ['comfortable', 32, 36]] as const) {
    await page.getByRole('group', { name: 'Density' }).getByRole('button', { name: density }).click()
    await expect.poll(() => value(page, '--space-section')).toBe(section)
    expect(await value(page, '--control-h')).toBe(control)
  }
})

test('header, toolbar and content share one left edge, and controls in a row one height', async ({ page, openDemo }) => {
  for (const width of [1280, 720]) {
    await page.setViewportSize({ width, height: 800 })
    for (const density of DENSITIES) {
      await openDemo({ window: 'design', density })
      const view = page.locator('[data-example=view]')
      const edges = await Promise.all([
        view.getByRole('heading', { name: 'Memory' }), view.getByRole('textbox', { name: 'Search notes' }), view.getByRole('heading', { name: 'This project' }),
      ].map(async part => Math.round((await part.boundingBox())!.x)))
      expect(new Set(edges).size, `${density} at ${width}: ${edges.join(', ')}`).toBe(1)

      const heights = await view.locator('[data-slot=toolbar]').locator('input, button').evaluateAll(all => all.map(control => control.getBoundingClientRect().height))
      expect(new Set(heights).size, `${density} at ${width}: ${heights.join(', ')}`).toBe(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    }
  }
})

test('menus, dialogs and messages open on the design page', async ({ page, openDemo }) => {
  await openDemo({ window: 'design', theme: 'oled' })
  await page.getByRole('button', { name: 'Open menu' }).click()
  await expect(page.getByRole('menuitem', { name: /Copy ID/ })).toBeFocused()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Open popover' }).click()
  await expect(page.getByText('Content of a popover')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Show message' }).click()
  await expect(page.getByRole('status')).toContainText('Note saved')
  await page.getByRole('button', { name: 'Open dialog' }).click()
  await expect(page.getByRole('dialog', { name: 'Delete this note?' })).toBeVisible()
})
