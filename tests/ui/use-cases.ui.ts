import { expect, ISSUE, issueRow, openView, test } from './demo'
import { calmClick, pause, savePromoVideo, zoomOut, zoomTo } from './videoCamera'

/**
 * End-to-end automation tests of the real BeadSpec+ UI (Harbor sample project, OLED default).
 *
 * Run fast E2E assertions:
 *   bun run test:e2e:use-cases
 *
 * Record 9 paced promotional MP4 videos (10–30s each) with smooth camera zooms:
 *   bun run videos:record
 */

test.describe('BeadSpec+ real-UI E2E use cases & promotional recordings', () => {
  test('01 — Progress dashboard: Harbor plans, active work, and completion summary', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'Progress')
    await expect(page.getByRole('heading', { name: 'Progress' }).first()).toBeVisible()
    await pause(page, 1800)

    const mainRegion = page.locator('main').first()
    await zoomTo(page, mainRegion, 1.18, 2400)

    // Scroll calmly down the Progress dashboard to reveal plan progress bars & recent activity.
    const planCard = page.getByText(/berth|reservation|plan/i).first()
    if (await planCard.isVisible()) {
      await zoomTo(page, planCard, 1.3, 2400)
    }

    await zoomOut(page, 1800)
    await savePromoVideo(page, '01-progress-dashboard-harbor-plans-and-status')
  })

  test('02 — Needs You inbox: inspecting and answering a blocking human decision', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'Needs you')
    const items = page.locator('[data-need]')
    const detail = page.locator('article')
    await expect(items.first()).toBeVisible()
    await pause(page, 1600)

    // Pick a decision item and zoom into the detail pane.
    const decisionRow = items.filter({ hasText: /Waits for your decision/ }).first()
    const title = await decisionRow.locator('.line-clamp-2').innerText()
    await calmClick(page, decisionRow, 1200)
    await expect(detail.getByRole('heading', { level: 2 })).toHaveText(title)

    await zoomTo(page, detail, 1.24, 2000)

    // Select the first decision option and click "Answer and close".
    const firstChoice = detail.getByRole('radio').first()
    await calmClick(page, firstChoice, 900)
    const answerBtn = detail.getByRole('button', { name: 'Answer and close' })
    await expect(answerBtn).toBeEnabled()
    await calmClick(page, answerBtn, 1600)

    // Verify the item cleared from the inbox and reopen it cleanly.
    await expect(items.filter({ hasText: title })).toHaveCount(0)
    await zoomOut(page, 1200)
    await calmClick(page, page.getByRole('button', { name: 'Reopen' }), 1400)
    await expect(items.filter({ hasText: title })).toHaveCount(1)

    await savePromoVideo(page, '02-needs-you-inbox-unblocking-agents-and-human-decisions')
  })

  test('03 — Unified Work: switching All / Focus / Ready and inspecting harbor-9k2.2 detail', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'All')
    const row = issueRow(page, ISSUE.title)
    await expect(row).toBeVisible()
    await pause(page, 1400)

    // Switch through Focus and Ready modes calmly.
    await calmClick(page, page.getByRole('button', { name: 'Focus', exact: true }).first(), 1600)
    await calmClick(page, page.getByRole('button', { name: 'Ready', exact: true }).first(), 1600)
    await calmClick(page, page.getByRole('button', { name: 'All', exact: true }).first(), 1200)

    // Open harbor-9k2.2 and zoom into the issue detail panel.
    await calmClick(page, row, 1200)
    await expect(page.getByText(ISSUE.id).first()).toBeVisible()

    const detailPanel = page.locator('[data-tour="task-detail"]').or(page.getByRole('tabpanel')).first()
    await zoomTo(page, detailPanel, 1.24, 2400)

    // Switch to Comments / Activity tab if present.
    const commentsTab = page.getByRole('tab', { name: /Comments|Activity/i }).first()
    if (await commentsTab.isVisible()) {
      await calmClick(page, commentsTab, 1800)
    }

    await zoomOut(page, 1400)
    await savePromoVideo(page, '03-unified-work-all-focus-ready-and-issue-detail-harbor-9k2')
  })

  test('04 — Kanban Board: viewing status columns and opening a Harbor card', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'Board')
    const board = page.locator('[data-tour="board"]').or(page.locator('main')).first()
    await expect(board).toBeVisible()
    await pause(page, 1800)

    // Zoom into the active columns of the Kanban board.
    await zoomTo(page, board, 1.2, 2200)

    // Click a Harbor issue card on the board to open its detail drawer/panel.
    const card = page.getByRole('button', { name: /Reject overlapping reservations|berth/i }).first()
    if (await card.isVisible()) {
      await calmClick(page, card, 2000)
      await zoomTo(page, page.locator('main').first(), 1.22, 2000)
    }

    await zoomOut(page, 1800)
    await savePromoVideo(page, '04-kanban-board-columns-and-harbor-issue-cards')
  })

  test('05 — OpenSpec Review: inspecting inline spec diff, accepting a requirement, and commenting', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'OpenSpec')
    await pause(page, 1200)

    await calmClick(page, page.getByRole('button', { name: 'Review add-berth-reservations' }), 1400)
    const review = page.locator('[data-tour="openspec-requirement-review"]')
    await expect(review).toBeVisible()
    await expect(page.getByText('1 of 9 accepted')).toBeVisible()

    // Navigate to Email delivery requirement and zoom into its inline diff against main spec.
    await calmClick(
      page,
      page.getByRole('navigation', { name: 'Outline' }).getByRole('button', { name: /Email delivery/ }),
      1200,
    )
    const emailCard = page.getByRole('article', { name: 'Email delivery' })
    await expect(emailCard.locator('ins').first()).toBeVisible()
    await zoomTo(page, emailCard, 1.25, 2200)

    // Accept the requirement and verify the counter increments.
    await calmClick(page, emailCard.getByRole('button', { name: 'Accept' }), 1400)
    await expect(page.getByText('2 of 9 accepted')).toBeVisible()

    // Add a short review comment.
    await calmClick(page, emailCard.getByRole('button', { name: 'Comment', exact: true }), 800)
    const commentBox = emailCard.getByRole('textbox', { name: 'Comment on this requirement' })
    await commentBox.fill('Keep retry backoff capped at 30 minutes.')
    await pause(page, 900)
    await calmClick(page, emailCard.getByRole('button', { name: 'Add comment' }), 1600)
    await expect(emailCard.getByText('Keep retry backoff capped at 30 minutes.')).toBeVisible()

    await zoomOut(page, 1400)
    await savePromoVideo(page, '05-openspec-review-berth-reservations-diff-and-comment')
  })

  test('06 — Cost Analysis: inspecting token spend, pricey stalled specs, and efficient quick wins', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'Costs')
    await expect(page.getByRole('heading', { name: /Cost/i }).first()).toBeVisible()
    await pause(page, 1800)

    // Zoom into the top summary metrics (total spend, tokens, cache reuse).
    const headerArea = page.locator('main').first()
    await zoomTo(page, headerArea, 1.2, 2400)

    // Look for interactive lens / filter or breakdown sections and inspect them calmly.
    const stalledHeading = page.getByText(/stalled|pricey|abandoned/i).first()
    if (await stalledHeading.isVisible()) {
      await zoomTo(page, stalledHeading, 1.28, 2400)
    }

    const quickWinsHeading = page.getByText(/quick win|token-efficient|efficient/i).first()
    if (await quickWinsHeading.isVisible()) {
      await zoomTo(page, quickWinsHeading, 1.28, 2200)
    }

    await zoomOut(page, 1600)
    await savePromoVideo(page, '06-cost-analysis-pricey-stalled-specs-and-quick-wins')
  })

  test('07 — Dependency Graph & Code Map: tracing upstream blockers and GitNexus impact', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'All')
    await calmClick(page, issueRow(page, ISSUE.title), 1200)

    // Open the Dependencies tab to reveal the interactive React Flow dependency graph.
    await calmClick(page, page.getByRole('tab', { name: 'Dependencies' }), 1800)
    const depArea = page.locator('.react-flow').or(page.getByRole('tabpanel')).first()
    await expect(depArea).toBeVisible()
    await zoomTo(page, depArea, 1.24, 2400)
    await zoomOut(page, 1200)

    // Navigate to Code / GitNexus view to show code-level call flows and impact.
    const codeNav = page.getByRole('navigation', { name: 'Main views' }).getByRole('button', { name: 'Code', exact: true })
    if (await codeNav.isVisible()) {
      await calmClick(page, codeNav, 1800)
      await zoomTo(page, page.locator('main').first(), 1.2, 2400)
      await zoomOut(page, 1400)
    }

    await savePromoVideo(page, '07-dependency-graph-and-gitnexus-code-impact-harbor-9k2')
  })

  test('08 — Cost Control: setting a Gas City daily spend cap and auto-suspend guardrail', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'Gas City')
    await expect(page.getByText('2 things need you, 1 agent is working on a bead, 2 are stuck')).toBeVisible()
    await pause(page, 1400)

    // Scroll calmly to the Daily spend guardrail inside the Gas City Usage panel.
    const guardrail = page.getByRole('region', { name: 'Daily spend guardrail' })
    await expect(guardrail).toBeVisible()
    await zoomTo(page, guardrail, 1.28, 1600)

    // Open the daily cap editor, set a $4.00/day cap, and enable auto-suspend.
    await calmClick(page, guardrail.getByRole('button', { name: /Set cap|Edit/ }), 900)
    const capInput = guardrail.getByLabel('Daily cap (USD)')
    await expect(capInput).toBeVisible()
    await capInput.fill('4')
    await pause(page, 900)

    const autoSuspend = guardrail.getByRole('switch', { name: 'Auto-suspend city when daily cap is reached' })
    await calmClick(page, autoSuspend, 1000)
    await expect(autoSuspend).toHaveAttribute('aria-checked', 'true')

    // Save the cap and verify the live progress bar & status/alert banner appear.
    await calmClick(page, guardrail.getByRole('button', { name: 'Save' }), 1600)
    await expect(guardrail.getByRole('progressbar', { name: 'Daily spend cap usage' })).toBeVisible()
    await expect(guardrail).toContainText('$4.00/day')
    await zoomTo(page, guardrail, 1.32, 2200)

    // Zoom back out to show the guardrail in context with the full Gas City overview.
    await zoomOut(page, 1500)
    await savePromoVideo(page, '08-cost-control-daily-spend-cap-and-auto-suspend-guardrail')
  })

  test('09 — Tools, Environments & Web View: checking SSH health and toggling loopback Web View', async ({ page, openDemo }) => {
    await openDemo()
    await calmClick(page, page.getByRole('button', { name: 'Settings' }), 1200)
    const settings = page.locator('[data-tour="settings"]')
    await expect(settings).toBeVisible()

    // Open Tools & Updates first so viewers see installed CLI versions.
    const toolsBtn = settings.getByRole('button', { name: /Tools & Updates|Tools/i }).first()
    if (await toolsBtn.isVisible()) {
      await calmClick(page, toolsBtn, 1600)
      await zoomTo(page, settings, 1.18, 1800)
      await zoomOut(page, 800)
    }

    // Reveal advanced settings if hidden and open Environments & Web View.
    const showAdvanced = settings.getByRole('button', { name: /Show advanced/ })
    if (await showAdvanced.isVisible()) {
      await calmClick(page, showAdvanced, 800)
    }
    await calmClick(page, settings.getByRole('button', { name: 'Environments & Web View' }), 1400)
    await expect(settings.locator('[data-environment-id="ssh:build-box"]')).toBeVisible()

    // Check remote SSH host health.
    const sshRow = settings.locator('[data-environment-id="ssh:build-box"]')
    await zoomTo(page, sshRow, 1.28, 1400)
    await calmClick(page, sshRow.getByRole('button', { name: 'Check health' }), 1400)
    await expect(sshRow).toContainText('Reachable (Linux / x86_64)')

    // Toggle loopback Web View companion server ON, inspect loopback commands, then turn OFF.
    const toggle = settings.getByRole('switch', { name: 'Web View companion server' })
    await zoomTo(page, toggle, 1.28, 1200)
    await calmClick(page, toggle, 1800)
    await expect(settings).toContainText('http://127.0.0.1:43173')
    await expect(settings).toContainText('beadspec --server --port 43173')
    await zoomOut(page, 1400)

    await savePromoVideo(page, '09-tools-updates-environments-and-loopback-web-view')
  })
})
