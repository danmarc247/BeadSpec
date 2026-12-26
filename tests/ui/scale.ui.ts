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

test('100,000 issues and 3,000 changes keep late matches accessible', async ({ page, openDemo }, testInfo) => {
  test.setTimeout(120_000)
  const times: Record<string, number> = {}
  const measure = async (name: string, action: () => Promise<void>) => {
    const start = performance.now()
    await test.step(name, action)
    times[name] = Math.round(performance.now() - start)
  }

  const rows = page.locator('[data-issue-row]')
  await measure('Load issues', async () => {
    await openDemo({ issues: 100_000, changes: 3_000 })
    await expect(rows.first()).toBeVisible({ timeout: 60_000 })
  })
  expect(await rows.count()).toBeLessThan(100)

  // Part 98997 is open and belongs to change 2997. Its 33 linked issues are all open.
  const issue = issueRow(page, 'part 98997')
  await measure('Search issues', async () => {
    await page.getByPlaceholder('Search…').fill('part 98997')
    await expect(issue).toBeVisible()
    await expect(rows).toHaveCount(1)
  })
  await issue.click()
  await expect(page.getByRole('heading', { name: /part 98997/ })).toBeVisible()

  const cards = page.getByTestId('change-card')
  await measure('Load changes', async () => {
    await openView(page, 'OpenSpec')
    await expect(cards.first()).toBeVisible()
  })
  expect(await cards.count()).toBeLessThan(40)

  await measure('Search changes', async () => {
    await page.getByPlaceholder('Search changes…').fill('module-cleanup-2997')
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText('module-cleanup-2997')
  })
  await expect(cards.getByText('0/33', { exact: true })).toBeVisible()
  await cards.getByRole('button', { name: 'proposal', exact: true }).click()
  await expect(page.getByText('Part 2997 of the module cleanup.')).toBeVisible()
  await testInfo.attach('Elapsed milliseconds', { body: JSON.stringify(times), contentType: 'application/json' })
})
