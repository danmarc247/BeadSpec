import type { Page } from '@playwright/test'
import { expect, issueRow, openTab, openView, still, test } from './demo'
import { accessibilityProblems } from './accessibility'

const CHANGE = 'add-berth-reservations'
const dialog = (page: Page) => page.getByRole('dialog', { name: /^Send to Gas City/ })
const sent = (page: Page) => page.evaluate(() =>
  window.__DEMO__!.calls.filter(call => /^(create_city_convoy|send_issue_to_city)$/.test(call.command)).map(call => call.args))

async function openChange(page: Page) {
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: `Review ${CHANGE}` }).click()
  await openTab(page, 'Overview')
  await page.getByRole('button', { name: 'Send to Gas City…' }).click()
  await expect(dialog(page).getByRole('radio').first()).toBeAttached()
}

test('sends the issues of a change to an agent and follows them', async ({ page, openDemo }) => {
  await openDemo()
  await openChange(page)
  await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused()
  await expect(dialog(page).getByText('Choose an agent first.')).toBeVisible()
  await dialog(page).getByRole('radio', { name: /^harbor\/coder/ }).check({ force: true })
  await expect(dialog(page).getByText(/can cost money/)).toBeVisible()
  await expect(dialog(page).getByText(/without asking/)).toBeVisible()
  expect(await sent(page)).toEqual([])
  await dialog(page).getByRole('button', { name: /^Send \d+ issues?$/ }).click()
  await expect(dialog(page).getByText(/^(\d+) of \1 issues? sent to harbor\/coder$/)).toBeVisible()
  expect((await sent(page)).length).toBeGreaterThan(1)
  await expect(dialog(page).getByText('Taken by harbor/coder-3')).toBeVisible({ timeout: 15_000 })
  await dialog(page).getByRole('button', { name: 'Open convoys' }).click()
  await expect(page.getByRole('tabpanel').getByRole('button', { name: new RegExp(CHANGE) })).toBeVisible()
})

test('sends one issue from its menu with the keyboard, in a narrow window', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 720, height: 700 })
  await openDemo()
  await openView(page, 'All')
  await issueRow(page, 'Outdated image decoder has a known vulnerability').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Send to Gas City…' }).click()
  await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused()
  await dialog(page).getByRole('radio', { name: /^harbor\/coder/ }).focus()
  await page.keyboard.press('Space')
  expect(await dialog(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await dialog(page).getByRole('button', { name: 'Send 1 issue' }).press('Enter')
  await expect(dialog(page).getByText('1 of 1 issue sent to harbor/coder')).toBeVisible()
  await expect(dialog(page).getByRole('button', { name: 'Done' })).toBeFocused()
})

test('explains why a city that is off gets no work', async ({ page, openDemo }) => {
  await openDemo({ gascity: 'off' })
  await openView(page, 'All')
  await issueRow(page, 'Outdated image decoder has a known vulnerability').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Send to Gas City…' }).click()
  await expect(dialog(page).getByText('port-city is not running')).toBeVisible()
  await expect(dialog(page).getByRole('button', { name: 'Send 1 issue' })).toBeDisabled()
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the dialog is readable before and after sending, ${theme} theme`, async ({ page, openDemo }) => {
    await openDemo({ theme })
    await openChange(page)
    await dialog(page).getByRole('radio', { name: /^harbor\/coder/ }).check({ force: true })
    await dialog(page).getByText('Commands', { exact: true }).click()
    await still(page)
    expect(await accessibilityProblems(page, '[data-tour="city-dispatch"]')).toEqual([])
    await dialog(page).getByRole('button', { name: /^Send \d+/ }).click()
    await expect(dialog(page).getByRole('button', { name: 'Done' })).toBeFocused()
    expect(await accessibilityProblems(page, '[data-tour="city-dispatch"]')).toEqual([])
  })
}
