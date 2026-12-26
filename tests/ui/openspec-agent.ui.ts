import { expect, measureContrast, openTab, openView, still, test } from './demo'

const ALL_THEMES = ['dark', 'light', 'oled', 'cream'] as const

test.describe('OpenSpec worktrees and Explore / Draft / Build agent workflow', () => {
  test('creates and cleanly removes a worktree, and confirms before removing a dirty worktree', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
    await openTab(page, 'Overview')

    const panel = page.locator('[data-tour="openspec-worktree-panel"]')
    await expect(panel).toBeVisible()
    await expect(panel.getByText('No worktree exists for this change yet')).toBeVisible()

    // Create a worktree and verify path & branch appear.
    await panel.getByRole('button', { name: 'Create worktree' }).click()
    await expect(panel.getByText('change/add-berth-reservations')).toBeVisible()
    await expect(panel.getByTestId('worktree-path')).toContainText('harbor-worktrees/add-berth-reservations')

    // Clean worktree removes directly without confirmation dialog.
    await panel.getByRole('button', { name: 'Remove worktree' }).click()
    await expect(panel.getByText('No worktree exists for this change yet')).toBeVisible()

    // Pre-seeded dirty worktree on rotate-webhook-keys refuses silent removal.
    await page.getByRole('button', { name: 'Changes', exact: true }).click()
    await page.getByRole('button', { name: 'Review rotate-webhook-keys' }).click()
    await openTab(page, 'Overview')

    const dirtyPanel = page.locator('[data-tour="openspec-worktree-panel"]')
    await expect(dirtyPanel.getByText('change/rotate-webhook-keys')).toBeVisible()
    await expect(dirtyPanel.getByText('2 uncommitted')).toBeVisible()

    await dirtyPanel.getByRole('button', { name: 'Remove worktree' }).click()
    const confirmDialog = page.locator('[data-tour="worktree-remove-confirm"]')
    await expect(confirmDialog).toBeVisible()
    await expect(confirmDialog.getByText('src/webhooks/keys.ts')).toBeVisible()

    // Keeping keeps the worktree intact.
    await confirmDialog.getByRole('button', { name: 'Keep worktree' }).click()
    await expect(confirmDialog).toBeHidden()
    await expect(dirtyPanel.getByText('change/rotate-webhook-keys')).toBeVisible()

    // Explicit confirmation removes it.
    await dirtyPanel.getByRole('button', { name: 'Remove worktree' }).click()
    await confirmDialog.getByRole('button', { name: 'Remove worktree anyway' }).click()
    await expect(dirtyPanel.getByText('No worktree exists for this change yet')).toBeVisible()
  })

  test('runs Explore notes/questions/decisions, Draft preview & apply, Build limits & Stop, and Gas City handoff', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
    await openTab(page, 'Explore & Build')

    const session = page.locator('[data-tour="openspec-agent-session"]')
    await expect(session).toBeVisible()

    // 1. Explore with the test driver. No real agent is offered.
    await expect(session.getByText('Real coding agents are not connected yet')).toBeVisible()
    await session.getByRole('button', { name: 'Start test session' }).click()
    await expect(session.getByText('Reviewed the existing specs for add-berth-reservations')).toBeVisible()

    const sidebar = session.locator('[data-tour="openspec-agent-notes-sidebar"]').first()
    await expect(sidebar.getByText('Until when may a skipper cancel a reservation?')).toBeVisible()
    await expect(sidebar.getByText('Daily waiting list runs at 06:00')).toBeVisible()
    await expect(sidebar.getByText('Cancelled reservations stay visible in history')).toBeVisible()

    // Confirm proposed decision and add a manual note.
    await sidebar.getByRole('button', { name: 'Confirm', exact: true }).click()
    await expect(sidebar.getByText('Confirmed', { exact: true })).toBeVisible()

    await sidebar.getByRole('button', { name: 'Add note' }).click()
    await sidebar.getByLabel('Note title').fill('Keep storm alerts prioritized')
    await sidebar.getByRole('button', { name: 'Save note' }).click()
    await expect(sidebar.getByText('Keep storm alerts prioritized')).toBeVisible()

    // Answer the open question and check settled decision.
    await sidebar.getByLabel(/Up to 24 hours before arrival/).check()
    await sidebar.getByRole('button', { name: 'Submit answer' }).click()
    await expect(sidebar.getByText('Cancellation cut-off: Up to 24 hours before arrival')).toBeVisible()

    // 2. Draft / Outline preview and apply
    await session.getByRole('tab', { name: 'Draft / Outline' }).click()
    const draft = session.locator('[data-tour="openspec-agent-draft"]')
    await expect(draft.getByText('There is no draft yet')).toBeVisible()
    await draft.getByRole('button', { name: 'Generate draft from notes' }).click()
    await expect(draft.getByText('Draft documents generated for add-berth-reservations.')).toBeVisible()
    await expect(draft.getByText('Nothing has been written yet')).toBeVisible()

    // The proposal exists, so it is not ticked, and replacing it shows the differences first.
    const proposal = draft.getByLabel('Include proposal.md')
    await expect(proposal).toBeEnabled()
    await expect(proposal).not.toBeChecked()
    await proposal.check()
    await draft.getByRole('button', { name: /Apply selected/ }).click()
    const question = page.locator('[data-tour="openspec-draft-replace"]')
    await expect(question.getByText('Replace proposal.md?')).toBeVisible()
    await expect(question.getByRole('region', { name: 'proposal.md' }).getByText('Removed', { exact: true }).first()).toBeAttached()
    await question.getByRole('button', { name: 'Keep my file' }).click()
    await expect(question).toBeHidden()
    await draft.getByRole('button', { name: /Apply selected/ }).click()
    await question.getByRole('button', { name: 'Replace file' }).click()
    await expect(draft.getByText(/Saved .*proposal\.md/)).toBeVisible()

    // What was explored is still there.
    await session.getByRole('tab', { name: 'Explore' }).click()
    await expect(sidebar.getByText('Keep storm alerts prioritized')).toBeVisible()
    await expect(sidebar.getByText('Daily waiting list runs at 06:00')).toBeVisible()

    // 3. Build mode: create worktree, configure limits, run the test driver, approve, Stop
    await session.getByRole('tab', { name: 'Build' }).click()
    const build = session.locator('[data-tour="openspec-agent-build"]')
    await expect(build).toBeVisible()

    await build.getByRole('button', { name: 'Create worktree' }).click()
    await expect(build.getByText('change/add-berth-reservations')).toBeVisible()

    // Adjust limits and start fake build run.
    await build.getByLabel('Time limit (minutes)').fill('10')
    await build.getByLabel('Budget limit (USD)').fill('3')
    await build.getByLabel('Turn limit').fill('6')
    await build.getByRole('button', { name: 'Start test run' }).click()

    const approvals = build.locator('[data-tour="openspec-agent-approvals"]')
    await expect(approvals).toBeVisible()
    await expect(approvals.getByText('bun run test:unit', { exact: true })).toBeVisible()
    await approvals.getByRole('button', { name: 'Allow once' }).click()
    await expect(build.getByText('Command approved.')).toBeVisible()

    // Stop the active run cleanly.
    await build.getByRole('button', { name: 'Stop run' }).click()
    await expect(build.getByText('Stopped by user.')).toBeVisible()

    // Verify Gas City handoff option works without starting any local agent.
    await build.getByRole('radio', { name: /Gas City handoff/ }).check({ force: true })
    await expect(build.locator('[data-tour="openspec-gascity-handoff"]')).toBeVisible()
    await expect(build.getByRole('button', { name: 'Send to Gas City…' })).toBeVisible()
  })

  for (const theme of ALL_THEMES) {
    test(`keeps readable contrast and no horizontal overflow in ${theme} theme`, async ({ page, openDemo }) => {
      await openDemo({ theme })
      await openView(page, 'OpenSpec')
      await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
      await openTab(page, 'Explore & Build')
      await still(page)

      const session = page.locator('[data-tour="openspec-agent-session"]')
      await session.getByRole('button', { name: 'Start test session' }).click()
      await expect(session.getByText('Reviewed the existing specs for add-berth-reservations')).toBeVisible()
      await still(page)

      const headingContrast = await measureContrast(session.getByRole('heading', { name: 'Notes & Decisions' }).first())
      expect(headingContrast, `${theme} heading contrast`).toBeGreaterThanOrEqual(4.5)

      const bodyContrast = await measureContrast(session.getByText('Reviewed the existing specs for add-berth-reservations'))
      expect(bodyContrast, `${theme} body contrast`).toBeGreaterThanOrEqual(4.5)

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `${theme} horizontal overflow`).toBeLessThanOrEqual(1)
    })
  }

  test('renders cleanly at 720px narrow layout with collapsible notes drawer', async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 800 })
    await openDemo({ theme: 'dark' })
    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
    await openTab(page, 'Explore & Build')

    const session = page.locator('[data-tour="openspec-agent-session"]')
    await session.getByRole('button', { name: 'Start test session' }).click()
    await expect(session.getByText('Reviewed the existing specs for add-berth-reservations')).toBeVisible()

    // Narrow drawer toggle reveals Notes, Questions, and Decisions.
    const drawerToggle = session.getByRole('button', { name: /^Notes \(/ })
    await expect(drawerToggle).toBeVisible()
    await drawerToggle.click()
    await expect(session.getByText('Until when may a skipper cancel a reservation?').first()).toBeVisible()

    const exploreOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(exploreOverflow).toBeLessThanOrEqual(1)

    await session.getByRole('tab', { name: 'Draft / Outline' }).click()
    await expect(session.locator('[data-tour="openspec-agent-draft"]')).toBeVisible()
    const draftOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(draftOverflow).toBeLessThanOrEqual(1)

    await session.getByRole('tab', { name: 'Build' }).click()
    await expect(session.locator('[data-tour="openspec-agent-build"]')).toBeVisible()
    const buildOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(buildOverflow).toBeLessThanOrEqual(1)
  })
})
