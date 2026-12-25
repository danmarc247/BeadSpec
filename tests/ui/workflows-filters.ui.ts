import { expect, openTab, openView, test } from './demo'
import { auditRegionContrast } from './contrast'

test('workflow picker checks setup prerequisites before confirming and hides unsafe PR formulas', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'OpenSpec')

  await page.getByRole('button', { name: 'Choose how work is done' }).click()
  const dialog = page.locator('[data-tour="workflow-picker"]')
  await expect(dialog).toBeVisible()

  // Superpowers requires project check files and disables confirmation until added.
  await expect(dialog.getByText('.gc/scripts/checks/')).toBeVisible()
  await expect(dialog.getByText('schemas/build')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Use workflow' })).toBeDisabled()

  // PR Pipeline hides the two unsafe formulas.
  await dialog.getByRole('radio', { name: /PR Pipeline/ }).click()
  const prSelect = dialog.locator('#workflow-pr-formula')
  await expect(prSelect).toBeVisible()
  const optionValues = await prSelect.locator('option').evaluateAll(opts => opts.map(o => (o as HTMLOptionElement).value))
  expect(optionValues).toEqual(['mol-pr-start', 'mol-pr-blast-radius', 'mol-pr-review', 'mol-pr-ship'])

  // Switch back to Superpowers, explicitly confirm adding check files, then confirm workflow.
  await dialog.getByRole('radio', { name: /Superpowers/ }).click()
  await dialog.getByRole('button', { name: 'Add check files…' }).click()
  await expect(dialog.getByText('Add .gc/scripts/checks/ and schemas/build to this project?')).toBeVisible()
  await dialog.getByRole('button', { name: 'Confirm adding files' }).click()
  await expect(dialog.getByText('Ready')).toBeVisible()

  const confirmBtn = dialog.getByRole('button', { name: 'Use workflow' })
  await expect(confirmBtn).toBeEnabled()
  await confirmBtn.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/Selected Superpowers/)).toBeVisible()
})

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

test('workflow picker and ViewFilterBar are readable across dark, light, oled, and cream themes at 720px width', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 720, height: 900 })
  for (const theme of ['dark', 'light', 'oled', 'cream'] as const) {
    await openDemo({ theme })
    await openView(page, 'Gas City')
    await openTab(page, 'Agents')
    const bar = page.locator('[data-tour="view-filters"]')
    await expect(bar).toBeVisible()
    const barIssues = await auditRegionContrast(page, '[data-tour="view-filters"]')
    expect(barIssues.failures, `ViewFilterBar contrast in ${theme}`).toEqual([])

    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: 'Choose how work is done' }).click()
    const picker = page.locator('[data-tour="workflow-picker"]')
    await expect(picker).toBeVisible()
    const pickerIssues = await auditRegionContrast(page, '[data-tour="workflow-picker"]')
    expect(pickerIssues.failures, `WorkflowPicker contrast in ${theme}`).toEqual([])
    await page.keyboard.press('Escape')
  }
})
