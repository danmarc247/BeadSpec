import type { Page } from '@playwright/test'
import { ISSUE, THEMES, expect, issueRow, mainNav, openTab, openView, test } from './demo'

/** View name in the main navigation, and something only that view shows. */
const VIEWS: Array<{ name: string; shows: (page: Page) => Promise<void> }> = [
  { name: 'Needs you', shows: page => expect(page.getByRole('heading', { name: 'Decide' })).toBeVisible() },
  { name: 'All', shows: page => expect(issueRow(page, ISSUE.title)).toBeVisible() },
  { name: 'Focus', shows: page => expect(issueRow(page, 'Cache vessel lookups by MMSI')).toBeVisible() },
  { name: 'Ready', shows: page => expect(issueRow(page, 'Weather provider client with retry and backoff')).toBeVisible() },
  { name: 'Health', shows: page => expect(page.getByRole('heading', { name: 'Beads connection' })).toBeVisible() },
  { name: 'Activity', shows: page => expect(page.getByText('GitNexus index refreshed').first()).toBeVisible() },
  { name: 'Code flows', shows: page => expect(page.getByText('ImportTides').first()).toBeVisible() },
  {
    name: 'Memory',
    shows: async page => {
      await page.getByRole('button', { name: /^branch:main \(/ }).click()
      await expect(page.getByRole('button', { name: /^branch:main,.*type:trajectory/ }).first()).toBeVisible()
    },
  },
  { name: 'Gas City', shows: page => expect(page.getByText('1 agent is working on a bead, 2 are stuck')).toBeVisible() },
  { name: 'OpenSpec', shows: page => expect(page.getByText('add-berth-reservations').first()).toBeVisible() },
]

for (const theme of THEMES) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page, openDemo }) => {
      await openDemo({ theme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    })

    test('native controls follow the theme', async ({ page }) => {
      await expect(page.locator('html')).toHaveCSS('color-scheme', theme)
      await page.emulateMedia({ media: 'print' })
      await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
    })

    test('the checklist in a description shows what is done', async ({ page }) => {
      await issueRow(page, ISSUE.title).click()
      const colour = (name: string) => page.getByRole('checkbox', { name, exact: true }).first()
        .evaluate(box => { const style = getComputedStyle(box); return { fill: style.backgroundColor, edge: style.borderTopColor } })
      await expect(page.getByRole('checkbox', { name: 'Done', exact: true })).toBeVisible()
      const token = (name: string) => page.evaluate(value => {
        const probe = document.body.appendChild(document.createElement('i'))
        probe.style.color = `var(${value})`
        const colour = getComputedStyle(probe).color
        probe.remove()
        return colour
      }, name)
      expect((await colour('Done')).fill).toBe(await token('--color-accent'))
      expect((await colour('Not done')).edge).toBe(await token('--color-border-control'))
    })

    for (const { name, shows } of VIEWS) {
      test(`${name} view shows its content`, async ({ page }) => {
        await openView(page, name)
        await shows(page)
      })
    }

    // Covers views that are added later and have no entry above yet.
    test('every item in the main navigation opens', async ({ page }) => {
      const items = mainNav(page).getByRole('button')
      await expect(items.filter({ hasText: 'Memory' })).toBeVisible()
      for (const name of await items.allTextContents()) {
        await openView(page, name)
        // A view that crashes takes the navigation down with it.
        await expect(mainNav(page)).toBeVisible()
      }
    })

    test('Health tabs show their content', async ({ page }) => {
      await openView(page, 'Health')
      for (const [tab, text] of [['Formulas', 'release-checklist'], ['Sessions', 'nightly audit'], ['Reviews', 'Startup cache']]) {
        await openTab(page, tab)
        await expect(page.getByText(text).first()).toBeVisible()
      }
    })

    test('issue details show every tab', async ({ page }) => {
      await issueRow(page, ISSUE.title).click()
      await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()
      await openTab(page, 'Dependencies')
      await expect(page.locator('.react-flow__node').first()).toBeVisible()
      await openTab(page, 'Activity')
      await expect(page.getByText('I reproduced this with two browsers').first()).toBeVisible()
      await openTab(page, 'Code changes')
      await expect(page.getByText('The commit message names harbor-9k2.2').first()).toBeVisible()
      await openTab(page, 'Impact')
      await expect(page.getByText('mapConstraintError').first()).toBeVisible()
    })

    test('an OpenSpec document opens in a tab', async ({ page }) => {
      await openView(page, 'OpenSpec')
      await page.getByRole('button', { name: 'proposal' }).first().click()
      await expect(page.getByText('Clerks reserve berths by phone')).toBeVisible()
    })
  })

  test(`quick capture window renders in ${theme} theme`, async ({ page, openDemo }) => {
    await openDemo({ theme, window: 'quick-capture' })
    await expect(page.getByRole('textbox')).toBeFocused()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  })
}

for (const scenario of [
  'no-project', 'first-run', 'empty', 'unlabelled', 'loading',
  'connecting', 'error', 'connect-error', 'recovery', 'bd-missing',
]) {
  test(`starts in the ${scenario} scenario`, async ({ page, openDemo }) => {
    await openDemo({ scenario })
    // A modal dialog hides the page behind it from the accessibility tree.
    await expect(page.getByLabel('Main views').or(page.getByRole('dialog')).first()).toBeAttached()
  })
}
