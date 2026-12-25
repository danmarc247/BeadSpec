import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { expect, issueRow, ISSUE, mainNav, openView, test } from './demo'

const asked = (page: Page) => page.evaluate(() => window.__DEMO__!.calls.map(call => call.command).filter(command => /cass|session_(index|messages)|search_sessions|find_commits/.test(command)))
const dialog = (page: Page) => page.getByRole('dialog')
const results = (page: Page) => page.getByRole('list', { name: 'Results' })
const session = (page: Page) => page.getByRole('complementary', { name: 'Session' })

async function search(page: Page, text: string) {
  await openView(page, 'Past sessions')
  await page.getByRole('searchbox', { name: 'Search past sessions' }).fill(text)
  await page.keyboard.press('Enter')
}

test('nothing is shown or asked while it is off', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()
  await expect(mainNav(page).getByRole('button', { name: 'Past sessions' })).toHaveCount(0)
  await expect(page.locator('[data-tour="related-sessions"]')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('Past sessions: what agents')
  await expect(page.getByRole('option', { name: /^Past sessions: what agents said/ })).toHaveCount(0)
  expect(await asked(page)).toEqual([])
})

test('the guide leads from the switch to the first result', async ({ page, openDemo }) => {
  await openDemo()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await dialog(page).getByRole('button', { name: 'Coding agents', exact: true }).click()
  await dialog(page).getByRole('switch', { name: 'Search past sessions' }).click()
  const guide = page.locator('[data-tour="sessions-wizard"]')
  for (const title of ['Search past sessions', 'When it helps', 'What CASS reads']) {
    await expect(guide).toHaveAccessibleName(title)
    await guide.getByRole('button', { name: 'Continue' }).click()
  }
  await expect(guide).toContainText('OpenAI, Anthropic')
  await expect(guide.getByRole('button', { name: 'Switch on the search' })).toBeDisabled()
  expect(await asked(page)).toEqual([])
  await guide.getByRole('checkbox', { name: /I have read the licence/ }).check()
  await guide.getByRole('button', { name: 'Switch on the search' }).click()
  await expect(guide).toContainText('CASS was not found on this computer')
  await guide.getByRole('button', { name: 'Look again' }).click()
  await expect(guide).toContainText('CASS 0.12.0 was found')
  await guide.getByRole('button', { name: 'Continue' }).click()
  expect(await asked(page)).not.toContain('build_session_index')
  await guide.getByRole('button', { name: 'Read all sessions' }).click()
  await expect(guide).toContainText('CASS is reading the sessions')
  await expect(guide).toContainText('CASS has an index')
  await guide.getByRole('button', { name: 'Continue' }).click()
  await guide.getByLabel('Search for').fill('touching reservations')
  await page.keyboard.press('Enter')
  await page.locator('[data-tour="settings"]').getByRole('button', { name: 'Close settings' }).click()
  await expect(results(page).getByRole('button')).toHaveCount(3)
})

test('a session leads to its commit and its issue', async ({ page, openDemo }) => {
  await openDemo({ sessions: 'ready' })
  await search(page, 'committed')
  await results(page).getByRole('button').first().click()
  await expect(session(page)).toContainText('The stricter rule also refuses touching reservations')
  const named = session(page).getByRole('region', { name: 'Named in this part' })
  await named.getByRole('button', { name: /Reject overlapping reservations$/ }).click()
  await expect(page.locator('[data-tour="sessions-commit"]')).toContainText('src/api/reservations.ts')
  await page.getByRole('button', { name: 'Past sessions' }).last().click()
  await named.getByRole('button', { name: /harbor-9k2\.3/ }).click()
  await expect(page.locator('[data-issue-detail="harbor-9k2.3"]')).toBeVisible()
})

test('an issue leads to the sessions that name it', async ({ page, openDemo }) => {
  await openDemo({ sessions: 'ready' })
  await issueRow(page, ISSUE.title).click()
  const section = page.getByRole('region', { name: 'Past sessions' })
  await section.getByRole('button', { name: 'Past sessions' }).click()
  await section.getByRole('button', { name: /^Reservation table and migration/ }).click()
  await expect(session(page)).toContainText('The constraint is called no_overlap')
})

test('the keyboard and the filters are enough', async ({ page, openDemo }) => {
  await openDemo({ sessions: 'ready' })
  await search(page, 'reservation')
  await results(page).getByRole('button').first().focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-row="1"]')).toBeFocused()
  await expect(page.locator('[data-row="1"]')).toHaveAttribute('aria-current', 'true')
  await page.getByRole('button', { name: 'This project', exact: true }).press('Enter')
  await page.getByRole('radio', { name: 'All projects' }).press('Enter')
  await expect(results(page)).toContainText('marina-billing')
})

for (const [sessions, text] of [
  ['not-installed', 'CASS was not found on this computer'], ['no-index', 'CASS has not read any session yet'],
  ['old', 'Newer ones may be missing'], ['slow', 'The search was not finished'], ['failing', 'The index of CASS has to be repaired'],
] as const) {
  test(`explains the state ${sessions}`, async ({ page, openDemo }) => {
    await openDemo({ sessions })
    if (['not-installed', 'no-index'].includes(sessions)) await openView(page, 'Past sessions')
    else await search(page, 'berth')
    await expect(page.locator('[data-tour="sessions-main"]')).toContainText(text)
  })
}

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`is readable in ${theme} and fits 720 pixels`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 900 })
    await openDemo({ sessions: 'old', theme })
    const fits = (region: string) => page.locator(region).evaluate(main =>
      [main, ...main.querySelectorAll('*')].filter(el => el.getBoundingClientRect().right > window.innerWidth + 1).map(el => el.textContent))
    await search(page, 'reservations')
    await results(page).getByRole('button').first().click()
    await expect(session(page).getByRole('region', { name: 'Named in this part' })).toBeVisible()
    expect(await fits('[data-tour="sessions-main"]')).toEqual([])
    expect((await auditRegionContrast(page, '[data-tour="sessions-main"]')).failures).toEqual([])

    await page.getByRole('button', { name: 'Guide', exact: true }).click()
    const guide = page.locator('[data-tour="sessions-wizard"]')
    for (let step = 1; step <= 7; step++) {
      await expect(guide).toContainText(`Step ${step} of 7`)
      expect(await fits('[data-tour="sessions-wizard"]')).toEqual([])
      expect((await auditRegionContrast(page, '[data-tour="sessions-wizard"]')).failures).toEqual([])
      if (step < 7) await guide.getByRole('button', { name: 'Continue' }).click()
    }
  })
}
