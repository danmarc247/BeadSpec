import { auditRegionContrast } from './contrast'
import { expect, issueRow, openTab, openView, test, THEMES, ISSUE } from './demo'

for (const theme of THEMES) {
  test.describe(`design system contrast & typography (${theme} theme)`, () => {
    test('loads Inter Variable and applies it to the document body', async ({ page, openDemo }) => {
      await openDemo({ theme })
      await expect(issueRow(page, ISSUE.title)).toBeVisible()

      const fontInfo = await page.evaluate(async () => {
        await document.fonts.ready
        const bodyFont = getComputedStyle(document.body).fontFamily
        const loadedInter = [...document.fonts].some(
          (face) => face.family.replace(/['"]/g, '') === 'Inter Variable' && face.status === 'loaded',
        )
        return { bodyFont, loadedInter }
      })

      expect(fontInfo.bodyFont).toContain('Inter Variable')
      expect(fontInfo.loadedInter, 'expected @fontsource-variable/inter font face to load').toBe(true)
    })

    test('renders task list labels, status pills, priority chips, and filter buttons at >= 4.5:1 WCAG contrast', async ({
      page,
      openDemo,
    }) => {
      await openDemo({ theme })
      await expect(issueRow(page, ISSUE.title)).toBeVisible()
      await issueRow(page, ISSUE.title).click()
      await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()

      const initial = await auditRegionContrast(page)
      expect(initial.checked).toBeGreaterThan(10)
      expect(initial.failures, `Low-contrast elements in ${theme} theme:\n${JSON.stringify(initial.failures, null, 2)}`).toEqual([])

      // Activate a FilterBar dropdown so active filter pill, count badge, and popover options are audited too
      await page.getByRole('button', { name: /^Status\b/ }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.getByRole('dialog').getByRole('checkbox', { name: /Open/ }).click()
      const activeBar = await auditRegionContrast(page)
      expect(activeBar.checked).toBeGreaterThan(10)
      expect(
        activeBar.failures,
        `Active FilterBar/popover contrast failures in ${theme} theme:\n${JSON.stringify(activeBar.failures, null, 2)}`,
      ).toEqual([])
    })

    test('renders every settings page and its search with accessible contrast', async ({ page, openDemo }) => {
      await openDemo({ theme, tracker: 'jira' })
      await page.getByRole('button', { name: 'Settings' }).click()
      const dialog = page.getByRole('dialog')
      const pages = dialog.getByRole('navigation', { name: 'Settings pages' }).getByRole('button')
      await expect(pages.first()).toBeVisible()
      for (const entry of await pages.all()) {
        await entry.click()
        await page.waitForTimeout(200)
        const { checked, failures } = await auditRegionContrast(page, '[data-tour=settings]')
        expect(checked).toBeGreaterThan(8)
        expect(failures, await entry.textContent() ?? '').toEqual([])
      }
      await dialog.getByRole('searchbox', { name: 'Search settings' }).fill('path')
      expect((await auditRegionContrast(page, '[data-tour=settings]')).failures).toEqual([])
    })

    test('renders Health and a failed start with accessible contrast', async ({ page, openDemo }) => {
      await openDemo({ theme })
      await openView(page, 'Health')
      await expect(page.getByText('checks found something to look at')).toBeVisible()
      for (const details of await page.locator('[data-tour=health-checks] summary').all()) await details.click()
      const health = await auditRegionContrast(page, '[data-tour=health-checks]')
      expect(health.checked).toBeGreaterThan(20)
      expect(health.failures).toEqual([])

      await openDemo({ theme, scenario: 'connect-error' })
      await page.getByText('Technical details').click()
      const failed = await auditRegionContrast(page, '[data-tour=connection-failed]')
      expect(failed.checked).toBeGreaterThan(8)
      expect(failed.failures).toEqual([])
    })

    test('renders the coding agents and a change with accessible contrast', async ({ page, openDemo }) => {
      for (const agents of ['mixed', 'no-server']) {
        await openDemo({ theme, agents })
        await page.getByRole('button', { name: 'Settings' }).click()
        await page.getByRole('button', { name: 'Coding agents', exact: true }).click()
        for (const details of await page.getByText(/^What works/).all()) await details.click()
        const change = agents === 'mixed' ? 'Update for OpenCode' : 'Remove BeadSpec+ from Codex'
        await page.getByRole('button', { name: change }).click()
        await expect(page.getByRole('region', { name: /\?$/ })).toContainText('MCP server')
        const { checked, failures } = await auditRegionContrast(page, '[data-tour=coding-agents]')
        expect(checked).toBeGreaterThan(20)
        expect(failures).toEqual([])
      }
    })

    test('renders the help and the GitNexus pages with accessible contrast', async ({ page, openDemo }) => {
      await openDemo({ theme, gitnexus: 'too-large' })
      await openView(page, 'Code flows')
      await page.getByRole('button', { name: 'Index this project' }).click()
      await expect(page.getByRole('alert')).toBeVisible()
      const setup = await auditRegionContrast(page, '[data-tour=gitnexus-setup]')
      await page.getByRole('button', { name: 'What is GitNexus?', exact: true }).click()
      const about = await auditRegionContrast(page, '[data-tour=gitnexus-about]')
      await page.keyboard.press('F1')
      const topic = await auditRegionContrast(page, '[data-tour=help]')
      await page.getByRole('searchbox', { name: 'Search the help' }).fill('bead')
      const results = await auditRegionContrast(page, '[data-tour=help]')
      for (const { checked, failures } of [setup, about, topic, results]) {
        expect(checked).toBeGreaterThan(5)
        expect(failures).toEqual([])
      }
    })

    test('renders shared ViewFilterBar, FilterMenu (resting, active, open), chips, and NoMatches with accessible contrast', async ({
      page,
      openDemo,
    }) => {
      await openDemo({ theme })
      await openView(page, 'Health')
      await openTab(page, 'Formulas')
      await expect(page.locator('[data-tour="view-filters"]')).toBeVisible()

      // Resting state
      const resting = await auditRegionContrast(page, '[data-tour="view-filters"]')
      expect(resting.checked).toBeGreaterThan(3)
      expect(
        resting.failures,
        `Resting ViewFilterBar contrast failures (${theme}):\n${JSON.stringify(resting.failures, null, 2)}`,
      ).toEqual([])

      // Open FilterMenu, select an option so button enters active state and chips render
      await page.getByRole('button', { name: 'Type' }).click()
      await expect(page.getByRole('dialog', { name: 'Type' })).toBeVisible()
      const popover = await auditRegionContrast(page, '[role="dialog"]')
      expect(popover.checked).toBeGreaterThan(2)
      expect(
        popover.failures,
        `FilterMenu popover contrast failures (${theme}):\n${JSON.stringify(popover.failures, null, 2)}`,
      ).toEqual([])

      await page.getByRole('checkbox', { name: /Workflow/ }).click()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('button', { name: 'Type, 1 selected' })).toBeVisible()

      const active = await auditRegionContrast(page, '[data-tour="view-filters"]')
      expect(active.checked).toBeGreaterThan(5)
      expect(
        active.failures,
        `Active ViewFilterBar contrast failures (${theme}):\n${JSON.stringify(active.failures, null, 2)}`,
      ).toEqual([])

      // Trigger NoMatches state and audit both the filter bar and the NoMatches empty state
      await page.getByRole('textbox', { name: 'Search formulas' }).fill('no-matching-formula-xyz')
      await expect(page.getByText('Nothing matches these filters')).toBeVisible()

      const noMatches = await auditRegionContrast(page, '[data-tour="view-filters"] + div')
      expect(noMatches.checked).toBeGreaterThanOrEqual(3)
      expect(
        noMatches.failures,
        `NoMatches state contrast failures (${theme}):\n${JSON.stringify(noMatches.failures, null, 2)}`,
      ).toEqual([])

      // Also verify Activity ViewFilterBar including DateOptions inputs in the When popover
      await openView(page, 'Activity')
      await expect(page.locator('[data-tour="view-filters"]')).toBeVisible()
      await page.getByRole('button', { name: 'When', exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'When' })).toBeVisible()
      const datePopover = await auditRegionContrast(page, '[role="dialog"]')
      expect(datePopover.checked).toBeGreaterThan(4)
      expect(
        datePopover.failures,
        `Activity date filter popover contrast failures (${theme}):\n${JSON.stringify(datePopover.failures, null, 2)}`,
      ).toEqual([])
    })

    test('renders the dependency graph and its list with accessible contrast', async ({ page, openDemo }) => {
      await openDemo({ theme })
      await issueRow(page, ISSUE.title).click()
      await openTab(page, 'Dependencies')
      await expect(page.locator('.react-flow__node-card').first()).toBeVisible()
      const graph = await auditRegionContrast(page, '[data-tour="dependencies"]')
      expect(graph.checked).toBeGreaterThan(15)
      expect(graph.failures, `Dependency graph (${theme}):\n${JSON.stringify(graph.failures, null, 2)}`).toEqual([])

      await page.getByRole('button', { name: 'Show as list' }).click()
      const list = await auditRegionContrast(page, '[data-tour="dependencies"]')
      expect(list.checked).toBeGreaterThan(15)
      expect(list.failures, `Dependency list (${theme}):\n${JSON.stringify(list.failures, null, 2)}`).toEqual([])
    })

    test('renders linked commits and a diff with accessible contrast', async ({ page, openDemo }) => {
      await openDemo({ theme })
      await issueRow(page, ISSUE.title).click()
      await openTab(page, 'Code changes')
      await expect(page.getByText('#48', { exact: true })).toBeVisible()
      const list = await auditRegionContrast(page, '[data-tour="code-changes"]')
      expect(list.checked).toBeGreaterThan(10)
      expect(list.failures, `Code changes list (${theme}):\n${JSON.stringify(list.failures, null, 2)}`).toEqual([])

      await page.getByRole('region', { name: 'Commits' }).getByRole('button', { name: 'Reject overlapping reservations', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Impact of createReservation' })).toBeVisible()
      const diff = await auditRegionContrast(page, '[data-tour="code-changes"]')
      expect(diff.checked).toBeGreaterThan(30)
      expect(diff.failures, `Diff (${theme}):\n${JSON.stringify(diff.failures, null, 2)}`).toEqual([])
    })

    test('renders the issue tracker with accessible contrast', async ({ page, openDemo }) => {
      const audit = async (selector: string) => {
        const { checked, failures } = await auditRegionContrast(page, selector)
        expect(checked, selector).toBeGreaterThan(5)
        expect(failures, `${selector} (${theme}):\n${JSON.stringify(failures, null, 2)}`).toEqual([])
      }
      await openDemo({ theme, tracker: 'linear' })
      await openView(page, 'Linear')
      await page.getByRole('button', { name: 'Read from Linear' }).click()
      await page.getByRole('list', { name: 'Issues and beads' }).getByRole('button', { name: /HAR-42/ }).click()
      await expect(page.getByRole('button', { name: 'Open in Linear' })).toBeVisible()
      await audit('[data-tour="tracker-main"]')
      await page.getByRole('button', { name: 'Setup', exact: true }).click()
      await expect(page.getByLabel('Team key')).toBeVisible()
      await audit('[role="dialog"]')
      await page.keyboard.press('Escape')
      await openView(page, 'Progress')
      await audit('[data-tour="progress-tracker"]')

      await openDemo({ theme, tracker: 'linear', trackerState: 'wrong-token' })
      await openView(page, 'Linear')
      await page.getByRole('button', { name: 'Read from Linear' }).click()
      await expect(page.getByRole('alert')).toBeVisible()
      await audit('[data-tour="tracker-main"]')
    })
  })
}

// The token tests check every colour pair in all four themes; this checks that the pages use them.
for (const [theme, label, scheme] of [['oled', 'OLED black', 'dark'], ['cream', 'Cream', 'light']] as const) {
  test(`${label} can be chosen in Settings and stays readable`, async ({ page, openDemo }) => {
    await openDemo({ theme: 'dark' })
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Appearance', exact: true }).click()
    await dialog.getByRole('radiogroup', { name: 'Theme' }).getByText(label, { exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await expect(page.locator('html')).toHaveCSS('color-scheme', scheme)
    expect((await auditRegionContrast(page, '[role=dialog]')).failures).toEqual([])
    await dialog.getByRole('button', { name: 'Close settings' }).click()

    await issueRow(page, ISSUE.title).click()
    await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()
    for (const [view, content, region] of [
      [null, 'Two clerks can reserve the same berth', undefined],
      ['Progress', '35 of 77 items done', '[data-tour=progress-main]'],
      ['Gas City', '1 agent is working on a bead, 2 are stuck', '[data-tour=gas-city]'],
    ] as const) {
      if (view) await openView(page, view)
      await expect(page.getByText(content)).toBeVisible()
      const { checked, failures } = await auditRegionContrast(page, region)
      expect(checked).toBeGreaterThan(10)
      expect(failures, view ?? 'All issues').toEqual([])
    }
  })
}
