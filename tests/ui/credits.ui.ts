import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { auditRegionContrast } from './contrast'
import { expect, issueRow, ISSUE, still, test } from './demo'

const ALL_THEMES = ['dark', 'light', 'oled', 'cream'] as const

async function openCreditsFromSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Credits', exact: true }).click()
  const credits = dialog.getByTestId('credits-section')
  await expect(credits).toBeVisible()
  return { dialog, credits }
}

test('opens Credits from Settings and Help, and searches across authors, tools and libraries', async ({ page, openDemo }) => {
  await openDemo({ theme: 'dark' })
  await expect(issueRow(page, ISSUE.title)).toBeVisible()

  const { dialog, credits } = await openCreditsFromSettings(page)

  // BeadSpec+ header, authors and external tools are visible by default.
  await expect(credits.getByRole('heading', { name: /^BeadSpec\+ / })).toBeVisible()
  await expect(credits.getByText('Dean Hart', { exact: true })).toBeVisible()
  await expect(credits.getByText('Beads', { exact: true })).toBeVisible()
  await expect(credits.getByText('GitNexus', { exact: true })).toBeVisible()
  await expect(credits.getByText('cssparser', { exact: true })).toBeVisible()

  // Search finds a direct frontend library with version, licence and source link.
  const search = credits.getByRole('searchbox', { name: 'Search credits' })
  await search.fill('react-markdown')
  await expect(credits.getByText('react-markdown', { exact: true })).toBeVisible()
  await expect(credits.getByRole('link', { name: /^Source for react-markdown/ })).toBeVisible()

  // Search also finds transitive Rust crates without expanding first.
  await search.fill('selectors')
  await expect(credits.getByText('selectors', { exact: true })).toBeVisible()
  await expect(credits.getByText('MPL-2.0', { exact: true }).first()).toBeVisible()

  // Category filter limits results cleanly.
  await search.fill('')
  await credits.getByRole('button', { name: /^Tools/ }).click()
  await expect(credits.getByRole('region', { name: 'External tools' })).toBeVisible()
  await expect(credits.getByRole('region', { name: 'Rust crates' })).toHaveCount(0)

  // Missing search shows calm empty state with Clear search.
  await search.fill('no-such-library-xyz')
  await expect(credits.getByText('No matching entries').first()).toBeVisible()
  await credits.getByRole('button', { name: 'Clear search' }).click()
  await expect(search).toHaveValue('')

  await dialog.getByRole('button', { name: 'Close settings' }).click()
  await expect(dialog).toBeHidden()

  // Also reachable from Help.
  await page.keyboard.press('F1')
  const help = page.getByRole('complementary', { name: 'Help' })
  await help.getByRole('button', { name: 'All topics' }).click()
  await help.getByRole('button', { name: 'Credits', exact: true }).click()
  await expect(page.getByRole('dialog').getByTestId('credits-section')).toBeVisible()
})

for (const theme of ALL_THEMES) {
  test(`Credits is readable and passes axe accessibility checks in ${theme} theme`, async ({ page, openDemo }) => {
    await openDemo({ theme })
    await expect(issueRow(page, ISSUE.title)).toBeVisible()
    await openCreditsFromSettings(page)
    await still(page)

    const { checked, failures } = await auditRegionContrast(page, '[data-tour=settings]')
    expect(checked).toBeGreaterThan(20)
    expect(failures, `Contrast failures in ${theme} theme:\n${JSON.stringify(failures, null, 2)}`).toEqual([])

    const axeViolations = await accessibilityProblems(page, '[data-tour=settings]')
    expect(axeViolations, `Axe violations in ${theme} theme:\n${JSON.stringify(axeViolations, null, 2)}`).toEqual([])
  })
}

test('Credits fits cleanly at 720px width with no horizontal overflow', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 720, height: 600 })
  await openDemo({ theme: 'dark' })
  await expect(issueRow(page, ISSUE.title)).toBeVisible()

  const { dialog, credits } = await openCreditsFromSettings(page)
  const content = dialog.locator('[data-settings-section="Credits"]')
  await expect(content).toBeVisible()

  // Default view fits without horizontal scroll.
  expect(await content.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)

  // Long SPDX expression (aws-lc-sys) also wraps without horizontal overflow.
  await credits.getByRole('searchbox', { name: 'Search credits' }).fill('aws-lc-sys')
  await expect(credits.getByText('aws-lc-sys', { exact: true })).toBeVisible()
  expect(await content.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
})
