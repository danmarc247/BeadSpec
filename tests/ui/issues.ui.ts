import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { ISSUE, expect, issueRow, openTab, openView, test, workspaceTabs } from './demo'

test('Ready lists only what can start, and its links open issues with a way back', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Ready')
  const waiting = 'Show wind warnings on the arrivals board'
  await expect(issueRow(page, 'Weather provider client with retry and backoff')).toBeVisible()
  await expect(page.locator('[data-issue-row]', { hasText: waiting })).toHaveCount(0)

  const row = page.locator('[data-index]', { hasText: 'Weather provider client' })
  await row.getByRole('button', { name: 'Unblocks 1 issue' }).click()
  await row.getByRole('button', { name: /Show wind warnings/ }).click()
  await expect(page.getByRole('heading', { name: waiting })).toBeVisible()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page.getByRole('heading', { name: 'Weather provider client with retry and backoff' })).toBeVisible()
})

test('a question opens its issue from a view without tabs', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Needs you')
  await page.getByRole('button', { name: 'Open issue' }).click()
  await expect(workspaceTabs(page)).toHaveCount(1)
})

test('the output of a poured formula leads to the new issue', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Health')
  await openTab(page, 'Formulas')
  await page.locator('[data-formula=incident-review]').getByRole('button', { name: 'Pour' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pour' }).click()
  await page.locator('pre').getByRole('button', { name: /^harbor-/ }).click()
  await expect(page.getByRole('heading', { name: 'incident-review' })).toBeVisible()
  await expect(workspaceTabs(page)).toHaveCount(1)
})

for (const [density, height] of [['compact', 54], ['default', 60], ['comfortable', 68]] as const) {
  test(`rows do not overlap at ${density} density`, async ({ page, openDemo }) => {
    await openDemo({ density })
    await expect(issueRow(page, ISSUE.title)).toBeVisible()
    const boxes = await page.locator('[data-issue-row]').evaluateAll(rows =>
      rows.map(row => { const { top, bottom } = row.getBoundingClientRect(); return { top, bottom } }))
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i].top).toBeGreaterThanOrEqual(boxes[i - 1].bottom)
      expect(boxes[i].top - boxes[i - 1].top).toBe(height)
    }
  })
}

test.describe('with the default demo open', () => {
  test.beforeEach(async ({ page, openDemo }) => {
    await openDemo()
    await expect(issueRow(page, ISSUE.title)).toBeVisible()
  })

  test('punctuation shortcuts work, and Ctrl+K also while typing', async ({ page }) => {
    await page.keyboard.press('Shift+?')
    await expect(page.getByRole('complementary', { name: 'Help' })).toBeVisible()
    await page.keyboard.press('Shift+?')
    await expect(page.getByRole('complementary', { name: 'Help' })).toHaveCount(0)
    await page.keyboard.press('/')
    await expect(page.getByPlaceholder('Search…')).toBeFocused()
    await page.keyboard.press('ControlOrMeta+k')
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible()
  })

  test('tab shortcuts act on the pane in use after a split', async ({ page }) => {
    await issueRow(page, ISSUE.title).click()
    await page.keyboard.press('ControlOrMeta+\\')
    await issueRow(page, 'Tide table import drops the last row').click()
    await expect(workspaceTabs(page)).toHaveCount(2)
    await expect(page.locator('[data-issue-row="harbor-4fd"]')).toHaveAttribute('aria-current', 'true')
    await page.keyboard.press('ControlOrMeta+w')
    await expect(workspaceTabs(page)).toHaveText([/Reject overlapping/])
  })

  test('holding Space opens the status menu and changes nothing', async ({ page }) => {
    const row = page.locator('[data-issue-row="harbor-7qa"]')
    await row.focus()
    await page.keyboard.down('Space')
    await page.keyboard.down('Space')
    await page.keyboard.down('Space')
    await page.keyboard.up('Space')
    await expect(page.getByRole('group', { name: 'Change status' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(row).toContainText('In progress')
    await expect(row).toBeFocused()
  })

  test('closed issues and system items can be brought into the list', async ({ page }) => {
    const total = page.getByRole('button', { name: '30 issues in this project. Clear all filters' })
    const search = page.getByPlaceholder('Search…')
    await page.getByRole('button', { name: 'Closed: 5', exact: true }).click()
    await search.fill('soap')
    await expect(issueRow(page, 'Remove the legacy SOAP endpoint')).toBeVisible()
    await expect(total).toBeVisible()
    await search.fill('storage review')
    await expect(page.getByText('No matching issues')).toBeVisible()
    await page.getByRole('switch', { name: 'Show system items (3)' }).click()
    await expect(issueRow(page, 'Wait for the storage review')).toBeVisible()
  })
})

test('the buttons of an item stay in view when the workspace is split', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await workspaceTabs(page).click({ button: 'right' })
  await page.getByRole('button', { name: 'Split Right' }).click()
  // Only the item in the left pane is open, so this is its button.
  const button = page.getByRole('button', { name: 'Close', exact: true })
  await expect(button).toBeInViewport({ ratio: 1 })
  await button.click({ trial: true })
})

test.describe('workflow runs', () => {
  const inspection = (page: Page) => page.getByRole('button', { name: /^Inspection of berth A7/ })
  const step = 'Check the piles of berth A7 under water'

  test('each run is one row that opens in place, and a switch lists all steps', async ({ page, openDemo }) => {
    await openDemo({ runs: 2 })
    await expect(inspection(page)).toContainText('2 of 7 steps done, 1 in progress, 1 blocked')
    // Closed and blocked steps are not in the default filter.
    await expect(inspection(page)).toContainText('4 issues')
    await expect(issueRow(page, step)).toHaveCount(0)

    await inspection(page).press('Enter')
    await expect(inspection(page)).toHaveAttribute('aria-expanded', 'true')
    await issueRow(page, step).click()
    await expect(page.getByRole('heading', { name: step })).toBeVisible()
    expect(await accessibilityProblems(page, '[aria-label="Issues"]')).toEqual([])

    await inspection(page).press('Enter')
    await expect(inspection(page)).toHaveAttribute('aria-current', 'true')
    await page.getByRole('switch', { name: 'Fold 2 workflow runs (11 issues)' }).click()
    await expect(inspection(page)).toHaveCount(0)
    await expect(issueRow(page, step)).toBeVisible()
  })

  test('a search opens the run around what it finds', async ({ page, openDemo }) => {
    await openDemo({ runs: 1 })
    await page.getByPlaceholder('Search…').fill('piles')
    await expect(issueRow(page, step)).toBeVisible()
    await expect(inspection(page)).toContainText('1 issue')
  })

  test('10,000 issues with 300 runs stay quick to open and close', async ({ page, openDemo }) => {
    await openDemo({ issues: 10_000, runs: 300 })
    // "Approve the repairs" comes first by title, and its run with it.
    await page.getByRole('button', { name: 'Sort Title ascending' }).click()
    await expect(page.locator('[data-run-row]').first()).toBeVisible()
    expect(await page.locator('[data-index]').count()).toBeLessThan(100)
    // From the click to the next picture, inside the page.
    const [slowest] = await page.evaluate(async () => {
      const times: number[] = []
      for (let i = 0; i < 10; i++) {
        const start = performance.now()
        document.querySelector<HTMLElement>('[data-run-row]')!.click()
        await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)))
        times.push(performance.now() - start)
      }
      return times.sort((a, b) => b - a)
    })
    expect(slowest).toBeLessThan(1000)
  })
})
