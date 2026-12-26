import { expect, issueRow, openView, test } from './demo'

test.describe('5,000 issues and 300 changes', () => {
  test.beforeEach(({ openDemo }) => openDemo({ issues: 5000, changes: 300 }))

  test('the issue list renders a window of rows and can be searched', async ({ page }) => {
    const rows = page.getByRole('button', { name: /harbor-x/ })
    await expect(rows.first()).toBeVisible()
    expect(await rows.count()).toBeLessThan(100)

    // Part 4,996 is open, so it is in the default status filter.
    await page.getByPlaceholder('Search…').fill('part 4996')
    await expect(issueRow(page, 'part 4996')).toBeVisible()
    await expect(rows).toHaveCount(1)
  })

  test('an OpenSpec change can be found by name', async ({ page }) => {
    await openView(page, 'OpenSpec')
    const cards = page.getByTestId('change-card')
    await expect(cards.first()).toBeVisible()
    expect(await cards.count()).toBeLessThan(40)

    await page.getByPlaceholder('Search changes…').fill('module-cleanup-287')
    await expect(page.getByText('module-cleanup-287', { exact: true })).toBeVisible()
    await expect(page.getByText('module-cleanup-12', { exact: true })).toHaveCount(0)
  })
})
