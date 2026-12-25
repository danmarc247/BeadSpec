import type { Page } from '@playwright/test'
import { HEALTH_TABS, ISSUE_TABS, VIEW_IDS } from '../../src/lib/tabs'
import { TABS_VERSION } from '../../src/stores/moduleSettings'
import { problemsInBothThemes } from './accessibility'
import { ISSUE, expect, issueRow, openTab, test } from './demo'
import { STOPS, visit } from './tour.screenshots'

// Checks the whole app with axe against WCAG 2.2 A and AA, in the dark and in the light theme.
// The tabs come from src/lib/tabs.ts, and the rest from the tour, so a new tab or a new stop of
// the tour is checked without a change here.

test.describe.configure({ mode: 'parallel' })

const check = async (page: Page, name: string) =>
  test.step(name, async () => expect.soft(await problemsInBothThemes(page), name).toEqual([]))

/** The same parts for both roles, so that every tab is checked with both wordings. */
const openAs = async (page: Page, role: 'manager' | 'developer', openDemo: (query: Record<string, string>) => Promise<void>) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript(settings => localStorage.setItem('beadspec:module-settings', JSON.stringify(settings)), {
    preset: 'custom', role, hidden: [], tabs: TABS_VERSION, // so that no tab is hidden for a manager
  })
  await openDemo({ theme: 'system', tracker: 'linear', sessions: 'ready' })
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
}

for (const role of ['developer', 'manager'] as const) {
  test(`every view for a ${role}`, async ({ page, openDemo }) => {
    test.setTimeout(120_000)
    await openAs(page, role, openDemo)
    for (const id of VIEW_IDS) {
      const tab = page.locator(`[data-tour-item="${id}"]`)
      await tab.click()
      await expect(tab).toHaveAttribute('aria-current', 'page')
      await check(page, id)
    }
  })

  test(`every tab of an issue and of Health for a ${role}`, async ({ page, openDemo }) => {
    test.setTimeout(120_000)
    await openAs(page, role, openDemo)
    await issueRow(page, ISSUE.title).click()
    for (const { label } of ISSUE_TABS) {
      await openTab(page, label)
      await check(page, `${label} in an issue`)
    }
    await page.locator('[data-tour-item="health"]').click()
    for (const { label } of HEALTH_TABS) {
      await openTab(page, label)
      await check(page, `${label} in Health`)
    }
  })
}

/** Rules that a stop does not have to follow, each with the reason. */
const EXCEPTIONS: Record<string, { rule: string; reason: string }> = {
  'project-menu': { rule: 'target-size', reason: 'The open menu covers a part of the buttons below it, as every menu does until it is closed.' },
  'cards-drag': { rule: 'color-contrast', reason: 'The card that is being dragged is faded in its old place, and the full card is under the pointer.' },
}

test('every exception belongs to a stop', () => {
  expect(Object.keys(EXCEPTIONS).filter(name => !STOPS.some(stop => stop.name === name))).toEqual([])
})

for (const stop of STOPS) {
  // A narrow window shows the same parts.
  if (stop.name.endsWith('-narrow')) continue
  test(stop.name, async ({ page, openDemo }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await visit(stop, page, openDemo, 'system')
    const allowed = EXCEPTIONS[stop.name]
    expect((await problemsInBothThemes(page)).filter(({ rule }) => rule !== allowed?.rule)).toEqual([])
  })
}
