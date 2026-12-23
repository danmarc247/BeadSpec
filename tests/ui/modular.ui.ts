import { ISSUE, expect, issueRow, mainNav, openView, test } from './demo'

test.describe('Modular Platform Mode & PM Mode Preset', () => {
  test('toggling OpenSpec, Gas City, and Git views off hides them cleanly while remaining views work', async ({
    page,
    openDemo,
  }) => {
    await openDemo()
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Gas City', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Code flows', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /^GitNexus/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Rig of port-city/ })).toBeVisible()

    // Open Settings and toggle OpenSpec, Gas City, and Git & PR / Code views OFF
    await page.getByRole('button', { name: 'Settings' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('Modules & Workspace Mode')).toBeVisible()

    // Upstream task source defaults to None (always works)
    await expect(dialog.getByRole('radio', { name: /None/ })).toHaveAttribute('aria-checked', 'true')

    await dialog.getByRole('switch', { name: 'OpenSpec' }).click()
    await dialog.getByRole('switch', { name: 'Gas City' }).click()
    await dialog.getByRole('switch', { name: 'Git & PR / Code views' }).click()
    await dialog.getByRole('button', { name: 'Close settings' }).click()

    // Disabled module nav items and top-bar indicators are hidden
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'Gas City', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'Code flows', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^GitNexus/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Rig of port-city/ })).toHaveCount(0)

    // Remaining enabled views stay 100% functional
    await openView(page, 'All')
    await expect(issueRow(page, ISSUE.title)).toBeVisible()
    await issueRow(page, ISSUE.title).click()
    await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()
    // Task Impact tab and git branch badge are hidden when Git views are off
    await expect(page.getByRole('tab', { name: 'Impact' })).toHaveCount(0)
    await expect(page.getByText('branch:main')).toHaveCount(0)

    await openView(page, 'Progress')
    await expect(page.locator('[data-tour="progress-main"]')).toBeVisible()
  })

  test('applying PM Mode preset hides Code flows & GitNexus pill and redirects off hidden view cleanly', async ({
    page,
    openDemo,
  }) => {
    await openDemo()
    await openView(page, 'Code flows')
    await expect(page.getByText('ImportTides').first()).toBeVisible()
    await expect(page.getByRole('button', { name: /^GitNexus/ })).toBeVisible()

    // Apply PM Mode preset from Settings
    await page.getByRole('button', { name: 'Settings' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: /PM Mode/ }).click()
    await expect(dialog.getByRole('button', { name: /PM Mode/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.getByRole('switch', { name: 'Git & PR / Code views' })).toHaveAttribute('aria-checked', 'false')
    await expect(dialog.getByRole('switch', { name: 'OpenSpec' })).toHaveAttribute('aria-checked', 'true')
    await expect(dialog.getByRole('switch', { name: 'Gas City' })).toHaveAttribute('aria-checked', 'true')
    await dialog.getByRole('button', { name: 'Close settings' }).click()

    // Code flows & GitNexus pill hidden, and app redirected cleanly to Progress
    await expect(mainNav(page).getByRole('button', { name: 'Code flows', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^GitNexus/ })).toHaveCount(0)
    await expect(page.locator('[data-tour="progress-main"]')).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Gas City', exact: true })).toBeVisible()

    // Customizing a toggle switches preset to Custom
    await page.getByRole('button', { name: 'Settings' }).click()
    await dialog.getByRole('switch', { name: 'Gas City' }).click()
    await expect(dialog.getByText('Custom', { exact: true })).toBeVisible()
  })

  test('opening openspec-only demo scenario lands cleanly on OpenSpec without errors', async ({
    page,
    openDemo,
  }) => {
    await openDemo({ scenario: 'openspec-only' })

    // Lands on OpenSpec view with changes visible
    await expect(page.getByText('add-berth-reservations').first()).toBeVisible()

    // Beads-only nav items are hidden, OpenSpec & Progress remain available
    await expect(mainNav(page).getByRole('button', { name: 'All', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'Focus', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'Ready', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Progress', exact: true })).toBeVisible()

    // Progress works cleanly without Beads
    await openView(page, 'Progress')
    await expect(page.locator('[data-tour="progress-main"]')).toBeVisible()
  })

  test('opening gascity-only demo scenario lands cleanly on Gas City without errors', async ({
    page,
    openDemo,
  }) => {
    await openDemo({ scenario: 'gascity-only' })

    await expect(page.getByRole('heading', { name: 'port-city' })).toBeVisible()
    await expect(page.getByRole('tablist', { name: 'Gas City' })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'All', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'Gas City', exact: true })).toBeVisible()
  })

  test('opening beads-only demo scenario lands cleanly on All tasks without errors', async ({
    page,
    openDemo,
  }) => {
    await openDemo({ scenario: 'beads-only' })

    await expect(issueRow(page, ISSUE.title)).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'All', exact: true })).toBeVisible()
  })
})
