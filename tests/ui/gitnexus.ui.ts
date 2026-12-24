import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, openTab, openView, test } from './demo'

const badge = (page: Page) => page.locator('[data-tour=gitnexus-status]')

const analyze = async (page: Page, name: string) => {
  await page.getByRole('textbox', { name: 'Symbol name' }).fill(name)
  await page.getByRole('button', { name: 'Analyze' }).click()
}

test('shows the install command in the setup and hides the badge without GitNexus', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'off' })
  await openView(page, 'Code flows')
  await expect(page.getByText('Free for noncommercial use only.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Index this project' })).toBeDisabled()
  await expect(badge(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Install GitNexus' }).click()
  await expect(page.getByTestId('tool-command-preview-gitnexus')).toHaveText('npm install -g gitnexus@latest')
  await page.getByRole('button', { name: 'May I use it at work?' }).click()
  await expect(page.getByRole('complementary', { name: 'Help' }).getByRole('heading', { name: 'May I use GitNexus at work?' })).toBeFocused()
})

test('indexes a project, says that the map is ready and leads to a first flow', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'unindexed' })
  await openView(page, 'Code flows')
  await expect(page.getByText('This project has 164 files.')).toBeVisible()
  await page.getByRole('button', { name: 'Index this project' }).click()
  await expect(page.getByText(/^Running for 0:0/)).toBeVisible()
  await expect(badge(page)).toHaveText(/indexing/)
  await expect(page.getByRole('heading', { name: 'Your map is ready' })).toBeVisible()
  await expect(badge(page)).toHaveText(/up to date/)
  await page.getByRole('button', { name: 'Open CreateReservation → FormatRange' }).click()
  await expect(page.getByRole('heading', { name: 'CreateReservation → FormatRange' })).toBeVisible()
})

test('asks for an update of an old GitNexus before indexing', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'outdated' })
  await openView(page, 'Code flows')
  await expect(page.getByText('BeadSpec+ needs GitNexus 1.6.5 or newer.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Update GitNexus' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Index this project' })).toBeDisabled()
})

test('says what to do when a project is too large', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'too-large' })
  await openView(page, 'Code flows')
  await page.getByRole('button', { name: 'Index this project' }).click()
  await expect(page.getByRole('alert')).toContainText('Close other programs and try again')
  await expect(page.getByRole('button', { name: 'Index this project' })).toBeEnabled()
})

test('explains GitNexus and returns to the flows, also in a narrow window', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Code flows')
  const toggle = page.getByRole('button', { name: 'What is GitNexus?', exact: true })
  await toggle.click()
  await expect(page.getByRole('heading', { name: 'GitNexus draws a map of your code' })).toBeVisible()
  await expect(page.getByText('importSpreadsheet', { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 520, height: 800 })
  const overflow = await page.locator('[data-tour=gitnexus-about]').evaluate(element => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await toggle.click()
  await expect(page.getByText('7 flows', { exact: true })).toBeVisible()
})

test('rebuilds an index that cannot be read', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'broken' })
  await openView(page, 'Code flows')
  await expect(page.getByText('The code index cannot be read')).toBeVisible()
  await page.getByRole('button', { name: 'Rebuild index' }).click()
  await expect(page.getByText('7 flows', { exact: true })).toBeVisible()
})

test('says how far a stale index is behind', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'stale' })
  await openView(page, 'Code flows')
  await expect(page.getByText('The index is 12 commits behind.')).toBeVisible()
  await expect(badge(page)).toHaveText(/12 behind/)
})

test('walks from a flow to a symbol and its caller with the keyboard', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Code flows')
  await page.getByRole('button', { name: /^CreateReservation → FormatRange/ }).press('Enter')
  await page.getByRole('button', { name: /^withTransaction/ }).press('Enter')
  await expect(page.getByRole('heading', { name: 'Callers (1)' })).toBeVisible()
  await page.getByRole('button', { name: /^reserveBerth/ }).press('Enter')
  await expect(page.getByRole('heading', { name: 'reserveBerth' })).toBeVisible()
  await page.getByRole('button', { name: 'Back to flows' }).press('Enter')
  await expect(page.getByRole('heading', { name: 'CreateReservation → FormatRange' })).toBeVisible()
})

test('forgets the open flow and symbol when the project changes', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Code flows')
  await page.getByRole('button', { name: /^CreateReservation → FormatRange/ }).click()
  await page.getByRole('button', { name: /^withTransaction/ }).click()
  await expect(page.getByRole('heading', { name: 'Callers (1)' })).toBeVisible()

  await page.getByRole('button', { name: 'Project: harbor' }).click()
  await page.getByRole('button', { name: 'tidepool', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Project: tidepool' })).toBeEnabled()
  await openView(page, 'Code flows')
  await expect(page.getByRole('heading', { name: 'Select a flow' })).toBeVisible()
})

test('impact asks which symbol is meant and never calls one unused', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await openTab(page, 'Impact')

  await analyze(page, 'parseRow')
  await expect(page.getByText('2 symbols are named parseRow. Which one?')).toBeVisible()
  await page.getByRole('button', { name: /vessels\.ts:35/ }).click()
  await expect(page.getByRole('region', { name: 'Used by' })).toContainText('importVessels')

  await analyze(page, 'verifyWebhook')
  await expect(page.getByText('Risk unknown')).toBeVisible()
  await expect(page.getByText('The symbol may still be used.')).toBeVisible()

  await analyze(page, 'noSuchName')
  await expect(page.getByText('Not in the index')).toBeVisible()
})

test('a symbol in a description has a hover card that leads to its impact', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await page.locator('.symbol-mention', { hasText: 'createReservation' }).first().hover()
  await expect(page.getByText('2 callers')).toBeVisible()
  await page.getByRole('button', { name: 'See what a change affects' }).click()
  await expect(page.getByRole('region', { name: 'Used by' })).toContainText('handlePost')
})
