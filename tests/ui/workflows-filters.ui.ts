import { expect, openTab, openView, test } from './demo'
import { auditRegionContrast } from './contrast'

test('shared ViewFilterBar chips and named saved filter views work in Gas City Agents, Orders, and Code flows', async ({ page, openDemo }) => {
  await openDemo()

  // 1. Gas City → Agents
  await openView(page, 'Gas City')
  await openTab(page, 'Agents')
  const agentsBar = page.locator('[data-tour="view-filters"]')
  await expect(agentsBar).toBeVisible()
  await agentsBar.getByRole('textbox', { name: 'Search agents' }).fill('coder')
  await agentsBar.getByRole('button', { name: /Saved views/ }).click()
  await page.getByRole('textbox', { name: 'Filter view name' }).fill('Coders only')
  await page.getByRole('button', { name: 'Save', exact: true }).click()

  await agentsBar.getByRole('button', { name: 'Clear all' }).click()
  await expect(agentsBar.getByRole('textbox', { name: 'Search agents' })).toHaveValue('')

  // Re-apply saved view with one click
  await agentsBar.getByRole('button', { name: /Saved views/ }).click()
  await page.getByRole('button', { name: 'Coders only', exact: true }).click()
  await expect(agentsBar.getByRole('textbox', { name: 'Search agents' })).toHaveValue('coder')

  // Delete saved view
  await agentsBar.getByRole('button', { name: /Saved views/ }).click()
  await page.getByRole('button', { name: 'Delete saved view Coders only' }).click()
  await expect(page.getByText('No saved views yet.')).toBeVisible()
  await page.keyboard.press('Escape')

  // 2. Gas City → Orders
  await openTab(page, 'Orders')
  const ordersBar = page.locator('[data-tour="view-filters"]')
  await expect(ordersBar).toBeVisible()
  await ordersBar.getByRole('button', { name: /Last run/ }).click()
  await page.getByRole('checkbox', { name: /^Failed/ }).click()
  await page.keyboard.press('Escape')
  await expect(ordersBar.getByRole('button', { name: /Remove filter Last run: Failed/ })).toBeVisible()
  await ordersBar.getByRole('button', { name: 'Clear all' }).click()

  // 3. GitNexus → Code flows
  await openView(page, 'Code flows')
  const flowsBar = page.locator('[data-tour="view-filters"]')
  await expect(flowsBar).toBeVisible()
  await flowsBar.getByRole('textbox', { name: 'Search flows' }).fill('tide')
  await flowsBar.getByRole('button', { name: /Saved views/ }).click()
  await page.getByRole('textbox', { name: 'Filter view name' }).fill('Tide flows')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await flowsBar.getByRole('button', { name: 'Clear all' }).click()
  await flowsBar.getByRole('button', { name: /Saved views/ }).click()
  await page.getByRole('button', { name: 'Tide flows', exact: true }).click()
  await expect(flowsBar.getByRole('textbox', { name: 'Search flows' })).toHaveValue('tide')
})

test('ViewFilterBar is readable across dark, light, oled, and cream themes at 720px width', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 720, height: 900 })
  for (const theme of ['dark', 'light', 'oled', 'cream'] as const) {
    await openDemo({ theme })
    await openView(page, 'Gas City')
    await openTab(page, 'Agents')
    const bar = page.locator('[data-tour="view-filters"]')
    await expect(bar).toBeVisible()
    const barIssues = await auditRegionContrast(page, '[data-tour="view-filters"]')
    expect(barIssues.failures, `ViewFilterBar contrast in ${theme}`).toEqual([])
  }
})
