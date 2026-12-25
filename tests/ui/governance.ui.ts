import { accessibilityProblems } from './accessibility'
import { ISSUE, expect, issueRow, mainNav, still, test } from './demo'

const ALL_THEMES = ['dark', 'light', 'oled', 'cream'] as const
const VIEW_ONLY_TEXT =
  'This project is set to View only. Change its permission in Project settings to make edits.'

test.describe('Project governance, per-project integrations, and extensions catalogue', () => {
  test('remote project defaults to view_only and disables edits until upgraded to normal', async ({
    page,
    openDemo,
  }) => {
    await openDemo({ project: 'remote' })

    const pill = page.getByTestId('project-permission-pill')
    await expect(pill).toBeVisible()
    await expect(pill).toContainText('View only')

    const newIssueBtn = page.getByRole('button', { name: 'New issue' })
    await expect(newIssueBtn).toBeDisabled()
    await expect(newIssueBtn).toHaveAttribute('title', VIEW_ONLY_TEXT)

    await issueRow(page, ISSUE.title).click()
    await expect(page.getByTestId('issue-view-only-notice')).toContainText(VIEW_ONLY_TEXT)
    await expect(page.locator('[data-tour="issue-close"]')).toBeDisabled()
    const commentBox = page.getByLabel('Add a comment')
    await expect(commentBox).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()

    // Clicking the View only pill opens Project permission in Settings
    await pill.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('Remote projects default to View only.')).toBeVisible()
    const permControl = dialog.getByTestId('project-permission-control')
    await expect(permControl.getByRole('radio', { name: 'View only' })).toBeChecked()

    // Upgrade this remote project to Normal
    await permControl.getByRole('radio', { name: 'Normal' }).check({ force: true })
    await expect(permControl.getByRole('radio', { name: 'Normal' })).toBeChecked()
    await dialog.getByRole('button', { name: 'Close settings' }).click()

    // View only indicator disappears and write controls are enabled
    await expect(pill).toHaveCount(0)
    await expect(newIssueBtn).toBeEnabled()
    await expect(page.getByTestId('issue-view-only-notice')).toHaveCount(0)
    await expect(commentBox).toBeEnabled()

    await commentBox.fill('Permission upgraded for edits')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('Permission upgraded for edits')).toBeVisible()
  })

  test('turning an integration off for one project hides its tab for that project only', async ({
    page,
    openDemo,
  }) => {
    await openDemo()

    // OpenSpec tab starts visible on harbor
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toBeVisible()

    // Open Settings > Integrations and override OpenSpec to Off for harbor
    await page.getByRole('button', { name: 'Settings' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Integrations', exact: true }).click()
    await expect(dialog.getByTestId('integrations-active-project')).toHaveText('harbor')

    const openspecRow = dialog.getByTestId('project-integration-openspec')
    await openspecRow.getByRole('radio', { name: 'Off' }).check({ force: true })
    await expect(openspecRow).toContainText('Off')
    await dialog.getByRole('button', { name: 'Close settings' }).click()

    // Hidden on harbor
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toHaveCount(0)

    // Switch to tidepool — OpenSpec stays visible there
    await page.getByRole('button', { name: 'Project: harbor' }).click()
    await page.getByRole('button', { name: 'tidepool' }).click()
    await expect(page.getByRole('button', { name: 'Project: tidepool' })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toBeVisible()

    // Switch back to harbor — OpenSpec remains hidden for harbor
    await page.getByRole('button', { name: 'Project: tidepool' }).click()
    await page.getByRole('button', { name: 'harbor', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Project: harbor' })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toHaveCount(0)
  })

  test('browsing the Extensions catalogue, filtering by ecosystem, viewing details, and previewing install/remove commands', async ({
    page,
    openDemo,
  }) => {
    await openDemo()

    await page.getByRole('button', { name: 'Settings' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Integrations', exact: true }).click()

    const catalogue = dialog.getByTestId('extensions-catalogue-section')
    await expect(catalogue).toBeVisible()
    await expect(catalogue.getByTestId('extensions-count')).toHaveText('19 of 19')

    // Filter to GitNexus and verify PolyForm Noncommercial notice + licence checkbox gate
    const ecosystemFilter = catalogue.getByRole('radiogroup', { name: 'Filter extensions by ecosystem' })
    await ecosystemFilter.getByRole('radio', { name: 'GitNexus' }).check({ force: true })
    const gitnexusCard = catalogue.getByTestId('extension-card-gitnexus-agent-mcp')
    await expect(gitnexusCard).toBeVisible()
    await expect(gitnexusCard).toContainText('PolyForm-Noncommercial-1.0.0')
    await expect(gitnexusCard.getByTestId('extension-licence-notice-gitnexus-agent-mcp')).toContainText('non-commercial')
    await expect(gitnexusCard).toContainText('Verified: 2026-12-23')
    await expect(gitnexusCard).toContainText('GITNEXUS_MCP_READ_ONLY=1')

    await gitnexusCard.getByRole('button', { name: /Install GitNexus for coding agents/ }).click()
    const confirmDialog = page.getByTestId('extension-confirm-dialog')
    await expect(confirmDialog).toBeVisible()
    await expect(confirmDialog.getByTestId('extension-command-preview')).toContainText('gitnexus')
    await expect(confirmDialog.getByRole('button', { name: 'Confirm install' })).toBeDisabled()
    await confirmDialog.getByRole('checkbox').check()
    await expect(confirmDialog.getByRole('button', { name: 'Confirm install' })).toBeEnabled()
    await confirmDialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(confirmDialog).toBeHidden()

    // Filter to Beads, confirm blocked tools are absent, toggle per-project switch, and preview+confirm install
    await ecosystemFilter.getByRole('radio', { name: 'Beads' }).check({ force: true })
    await expect(catalogue.getByTestId('extension-card-stringer')).toBeVisible()
    const bdSetupCard = catalogue.getByTestId('extension-card-beads-agent-setup')
    await expect(bdSetupCard).toBeVisible()
    const catalogueText = await catalogue.innerText()
    expect(catalogueText).not.toMatch(/\bcass\b|beads_viewer|beads_rust|bead-forge/i)

    const projectToggle = bdSetupCard.getByRole('switch', { name: /Enable Beads for coding agents/ })
    await expect(projectToggle).toHaveAttribute('aria-checked', 'false')
    await projectToggle.click()
    await expect(projectToggle).toHaveAttribute('aria-checked', 'true')

    await bdSetupCard.getByRole('button', { name: /Install Beads for coding agents/ }).click()
    await expect(confirmDialog).toBeVisible()
    await expect(confirmDialog).toContainText('Licence: MIT')
    await expect(confirmDialog.getByTestId('extension-command-preview')).toHaveText('bd setup claude')
    await confirmDialog.getByRole('button', { name: 'Confirm install' }).click()
    await expect(confirmDialog).toBeHidden()

    await expect(bdSetupCard.getByTestId('extension-result-beads-agent-setup')).toContainText('simulated install')
    const calls = await page.evaluate(() => window.__DEMO__!.calls.map(call => call.command))
    expect(calls).toContain('run_extension_action')

    // Remove preview shows exact remove command
    await bdSetupCard.getByRole('button', { name: /Remove Beads for coding agents/ }).click()
    await expect(confirmDialog.getByTestId('extension-command-preview')).toHaveText('bd setup claude --remove')
    await confirmDialog.getByRole('button', { name: 'Cancel' }).click()
  })

  for (const theme of ALL_THEMES) {
    test(`governance controls and Extensions catalogue stay readable in ${theme} theme at 720px`, async ({
      page,
      openDemo,
    }) => {
      await page.setViewportSize({ width: 720, height: 800 })
      await openDemo({ project: 'remote', theme })

      await expect(page.getByTestId('project-permission-pill')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(720)

      await page.getByRole('button', { name: 'Settings', exact: true }).click()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('button', { name: 'Integrations', exact: true }).click()
      await expect(dialog.getByTestId('project-integrations-section')).toBeVisible()
      await expect(dialog.getByTestId('extensions-catalogue-section')).toBeVisible()
      await still(page)

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(720)
      expect(await accessibilityProblems(page, '[data-tour="settings"]')).toEqual([])
    })
  }
})
