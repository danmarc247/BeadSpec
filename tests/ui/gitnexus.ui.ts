import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, openTab, openView, test } from './demo'

const badge = (page: Page) => page.getByRole('button', { name: /^GitNexus/ })

const analyze = async (page: Page, name: string) => {
  await page.getByRole('textbox', { name: 'Symbol name' }).fill(name)
  await page.getByRole('button', { name: 'Analyze' }).click()
}

test('explains how to install GitNexus and hides the badge without it', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'off' })
  await openView(page, 'Code flows')
  await expect(page.getByText('PolyForm Noncommercial')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Index this project' })).toBeDisabled()
  await expect(badge(page)).toHaveCount(0)
})

test('indexes a project and then shows its flows', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'unindexed' })
  await openView(page, 'Code flows')
  await page.getByRole('button', { name: 'Index this project' }).click()
  await expect(badge(page)).toHaveText(/indexing/)
  await expect(page.getByRole('button', { name: /^CreateReservation → FormatRange/ })).toBeVisible()
  await expect(badge(page)).toHaveText(/up to date/)
})

test('rebuilds an index that cannot be read', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'broken' })
  await openView(page, 'Code flows')
  await expect(page.getByText('The code index cannot be read')).toBeVisible()
  await page.getByRole('button', { name: 'Rebuild index' }).click()
  await expect(page.getByText('7 of 7 flows')).toBeVisible()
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
  await expect(page.getByText('That does not prove nothing uses it.')).toBeVisible()

  await analyze(page, 'noSuchName')
  await expect(page.getByText('Not in the index')).toBeVisible()
})

test('a symbol in a description has a hover card that leads to its impact', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await page.locator('.symbol-mention', { hasText: 'createReservation' }).first().hover()
  await expect(page.getByText('2 callers')).toBeVisible()
  await page.getByRole('button', { name: 'See what a change affects' }).click()
  await expect(page.getByRole('region', { name: 'Used by' })).toContainText('submitReservation')
})
