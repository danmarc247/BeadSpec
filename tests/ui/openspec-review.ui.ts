import { expect, openTab, openView, test, THEMES } from './demo'

test.describe('OpenSpec review workspace', () => {
  test('reviews requirements with accept, undo, inline diffs, comments and filters', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()

    const review = page.locator('[data-tour="openspec-requirement-review"]')
    await expect(review).toBeVisible()
    await expect(page.getByText('1 of 9 accepted')).toBeVisible()

    // Select a modified requirement and inspect its inline diff against main spec.
    await page.getByRole('navigation', { name: 'Outline' }).getByRole('button', { name: /Email delivery/ }).click()
    const emailCard = page.getByRole('article', { name: 'Email delivery' })
    await expect(emailCard).toBeVisible()
    await expect(emailCard.getByRole('button', { name: 'Compared to main spec' })).toHaveAttribute('aria-pressed', 'true')
    await expect(emailCard.locator('ins').first()).toBeVisible()
    await expect(emailCard.locator('del').first()).toBeVisible()

    // Accept and undo via buttons, then via keyboard shortcuts (A / Z).
    await emailCard.getByRole('button', { name: 'Accept' }).click()
    await expect(page.getByText('2 of 9 accepted')).toBeVisible()
    await emailCard.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByText('1 of 9 accepted')).toBeVisible()

    await page.keyboard.press('a')
    await expect(page.getByText('2 of 9 accepted')).toBeVisible()
    await page.keyboard.press('z')
    await expect(page.getByText('1 of 9 accepted')).toBeVisible()

    // Add a comment on the requirement.
    await emailCard.getByRole('button', { name: 'Comment', exact: true }).click()
    const commentBox = emailCard.getByRole('textbox', { name: 'Comment on this requirement' })
    await commentBox.fill('Keep retry backoff capped at 30 minutes.')
    await emailCard.getByRole('button', { name: 'Add comment' }).click()
    await expect(emailCard.getByText('Keep retry backoff capped at 30 minutes.')).toBeVisible()

    // Filter requirements using the shared ViewFilterBar.
    const filterBar = review.locator('[data-tour="view-filters"]')
    await filterBar.getByRole('button', { name: 'Change', exact: true }).click()
    await page.getByRole('checkbox', { name: /^Removed/ }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('article', { name: 'Fax confirmation' })).toBeVisible()

    // No-matches state and Clear filters.
    await filterBar.getByRole('textbox', { name: 'Search requirements' }).fill('nonexistent-clause')
    await expect(page.getByText('Nothing matches these filters')).toBeVisible()
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(page.getByRole('article', { name: 'Reject overlapping reservations' })).toBeVisible()
  })

  test('shows renamed deltas and previews/archives a change', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: 'Review rotate-webhook-keys' }).click()

    await page.getByRole('navigation', { name: 'Outline' }).getByRole('button', { name: /Key page/ }).click()
    const renamedCard = page.getByRole('article', { name: 'Key page' })
    await expect(renamedCard).toBeVisible()
    await expect(renamedCard.getByText('Renamed')).toBeVisible()
    await expect(renamedCard.getByText('was “Secret page”')).toBeVisible()

    // Open overview, check next step, preview archive and archive the change.
    await openTab(page, 'Overview')
    await expect(page.locator('[data-tour="openspec-next-step"]')).toBeVisible()
    await page.getByRole('button', { name: /Archive early|Preview archive/ }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('openspec/changes/archive/')).toBeVisible()
    const unfinished = dialog.getByRole('checkbox')
    if (await unfinished.isVisible()) await unfinished.check()
    await dialog.getByRole('button', { name: 'Archive change' }).click()
    await expect(page.getByText('Archived', { exact: true }).first()).toBeVisible()
  })

  test('browses and filters main specs with the shared filter bar', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'OpenSpec')
    await openTab(page, 'Specs')

    const browser = page.locator('[data-tour="openspec-specs-browser"]')
    await expect(browser).toBeVisible()
    const filterBar = browser.locator('[data-tour="view-filters"]')
    await expect(filterBar).toBeVisible()

    // Filter to specs changed by an open change.
    await filterBar.getByRole('button', { name: 'Active changes' }).click()
    await page.getByRole('radio', { name: /^Changed by an open change/ }).click()
    await expect(filterBar.getByRole('button', { name: /Remove filter Active changes/ })).toBeVisible()

    // Search and jump from a spec to its active change.
    await filterBar.getByRole('textbox', { name: 'Search specs' }).fill('notifications')
    await expect(browser.getByRole('heading', { name: 'notifications' })).toBeVisible()
    await browser.getByRole('button', { name: 'add-berth-reservations' }).click()
    await expect(page.locator('[data-tour="openspec-requirement-review"]')).toBeVisible()
  })

  test('validates all changes and creates a new change', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'OpenSpec')

    // Validate all
    await page.locator('[data-tour="openspec-validate-all"]').click()
    const validateDialog = page.getByRole('dialog')
    await expect(validateDialog.getByText(/have errors|follow the OpenSpec format/)).toBeVisible()
    await validateDialog.getByRole('button', { name: 'Close' }).click()

    // Create change
    await page.locator('[data-tour="openspec-new-change"]').click()
    const newDialog = page.getByRole('dialog')
    await newDialog.getByLabel('What should change, and why?').fill('Show tide times on the berth map')
    await expect(newDialog.getByLabel('Name')).toHaveValue('show-tide-times-on-berth')
    await newDialog.getByRole('button', { name: 'Create change' }).click()
    await expect(page.locator('[data-tour="openspec-change-overview"]')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'show-tide-times-on-berth' })).toBeVisible()
  })

  test('handles unsupported OpenSpec CLI gracefully while keeping review readable', async ({ page, openDemo }) => {
    await openDemo({ openspec: 'off' })
    await openView(page, 'OpenSpec')

    await page.locator('[data-tour="openspec-validate-all"]').click()
    await expect(page.getByRole('dialog').getByText(/OpenSpec command was not found/)).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()

    // Requirements review still works without the CLI.
    await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
    await expect(page.locator('[data-tour="openspec-requirement-review"]')).toBeVisible()
    await openTab(page, 'Overview')
    await expect(page.getByText(/OpenSpec command was not found/).first()).toBeVisible()
  })

  test('virtualizes and filters 500 requirements smoothly', async ({ page, openDemo }) => {
    await openDemo({ requirements: 500 })
    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: 'Review harbor-rulebook' }).click()
    await expect(page.getByText('0 of 500 accepted')).toBeVisible()
    await page.getByRole('textbox', { name: 'Search requirements' }).fill('Rule 497')
    await expect(page.getByRole('article', { name: 'Rule 497' })).toBeVisible()
  })

  test('settles a ticked task whose issue is open, from the plan and with undo', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
    await openTab(page, 'Overview')
    const differences = page.locator('[data-tour="openspec-differences"]')
    await expect(differences).toContainText('2.1 Expose reservation search endpoint')

    const close = differences.getByRole('button', { name: 'Close issue harbor-9k2.3' })
    await close.focus()
    await page.keyboard.press('Enter')
    await expect(differences).not.toContainText('2.1 Expose reservation search endpoint')
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(close).toBeVisible()

    // The issue tells the same story, and only there.
    await differences.getByRole('button', { name: 'harbor-9k2.3', exact: true }).click()
    const panel = page.locator('details').filter({ has: page.getByText('add-berth-reservations', { exact: true }) })
    await panel.locator('summary').first().click()
    await expect(panel.getByRole('button', { name: 'tasks.md, line 8' })).toBeVisible()
    await expect(panel.getByText('Drift detected')).toHaveCount(0)
  })

  for (const theme of THEMES) {
    test(`renders cleanly at 520px in ${theme} theme with no horizontal overflow`, async ({ page, openDemo }) => {
      await page.setViewportSize({ width: 520, height: 800 })
      await openDemo({ theme })
      await openView(page, 'OpenSpec')

      // Check Specs browser at 520px
      await openTab(page, 'Specs')
      await expect(page.locator('[data-tour="openspec-specs-browser"]')).toBeVisible()
      const specsOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(specsOverflow).toBeLessThanOrEqual(1)

      // Check Requirement review & Overview at 520px
      await openTab(page, 'Changes')
      await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
      await expect(page.locator('[data-tour="openspec-requirement-review"]')).toBeVisible()
      const reviewOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(reviewOverflow).toBeLessThanOrEqual(1)

      await openTab(page, 'Overview')
      await expect(page.locator('[data-tour="openspec-change-overview"]')).toBeVisible()
      const overviewOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overviewOverflow).toBeLessThanOrEqual(1)
    })
  }
})
