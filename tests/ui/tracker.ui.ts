import type { Page } from '@playwright/test'
import { expect, issueRow, ISSUE, mainNav, openView, test } from './demo'

const asked = (page: Page) => page.evaluate(() => window.__DEMO__!.calls.filter(call => /tracker/.test(call.command)).map(call => call.command))
const list = (page: Page) => page.getByRole('list', { name: 'Issues and beads' })
const details = (page: Page) => page.getByRole('complementary', { name: 'Details' })

for (const [tracker, name, key] of [
  ['linear', 'Linear', 'HAR-42'], ['jira', 'Jira', 'HRB-101'], ['github', 'GitHub', '#112'], ['gitlab', 'GitLab', '#21'],
] as const) {
  test(`${name} issues are paired with beads after one click`, async ({ page, openDemo }) => {
    await openDemo({ tracker })
    await openView(page, name)
    await expect(page.getByText(`Nothing was read from ${name} yet`)).toBeVisible()
    await expect(list(page).getByRole('button').first()).toContainText('Linked, not compared')
    await page.getByRole('button', { name: `Read from ${name}` }).click()
    await expect(page.getByRole('status').filter({ hasText: /^Read \d+ issues of/ })).toBeVisible()
    await list(page).getByRole('button', { name: new RegExp(key) }).click()
    await expect(details(page).getByRole('region', { name })).toContainText(key)
    await expect(details(page).getByRole('region', { name: 'This project' })).toBeVisible()
    await expect(details(page).getByRole('button', { name: `Open in ${name}` })).toBeVisible()
  })
}

test('nothing of a tracker is shown or asked while it is off', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Progress')
  await expect(page.locator('[data-tour="progress-main"]')).toContainText('Progress')
  await expect(page.locator('[data-tour="progress-tracker"]')).toHaveCount(0)
  await expect(mainNav(page).getByRole('button', { name: 'Linear' })).toHaveCount(0)
  expect(await asked(page)).toEqual([])
})

test('the dashboard shows the counts and leads to the mapping', async ({ page, openDemo }) => {
  await openDemo({ tracker: 'jira' })
  await openView(page, 'Progress')
  const widget = page.locator('[data-tour="progress-tracker"]')
  await expect(widget.getByText('Linked', { exact: true })).toBeVisible()
  await widget.getByRole('button', { name: 'Read from Jira' }).click()
  await expect(widget.getByText('Only in Jira')).toBeVisible()
  await widget.getByRole('button', { name: 'Show mapping' }).click()
  await expect(page.locator('[data-tour="tracker-main"]')).toBeVisible()
})

test('a bead shows its outside issue', async ({ page, openDemo }) => {
  await openDemo({ tracker: 'linear' })
  await issueRow(page, ISSUE.title).click()
  const card = page.getByRole('region', { name: 'Linear issue' })
  await expect(card).toContainText('HAR-42')
  await card.getByRole('button', { name: 'Read from Linear' }).click()
  await expect(card.getByRole('row', { name: /^Title/ })).toContainText('Reject overlapping reservations, also for the same skipper')
  await card.getByRole('button', { name: 'Show in mapping' }).click()
  await expect(details(page)).toContainText('harbor-9k2.2')
})

test('the keyboard is enough, with thousands of issues', async ({ page, openDemo }) => {
  await openDemo({ tracker: 'linear', trackerIssues: 5000 })
  await openView(page, 'Linear')
  await page.getByRole('button', { name: 'Read from Linear' }).press('Enter')
  await expect(page.getByText(/^Read 5,006 issues/)).toBeVisible()
  const rows = list(page).getByRole('button')
  expect(await rows.count()).toBeLessThan(60)

  await rows.first().focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('[data-row="1"]')).toBeFocused()
  await expect(page.locator('[data-row="1"]')).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press('End')
  await expect(rows.last()).toBeFocused()
  await expect(rows.last()).toHaveAttribute('aria-current', 'true')
  await expect(details(page)).toContainText('Only in')
})

test('a tracker is never asked twice by itself', async ({ page, openDemo }) => {
  await page.clock.install()
  await openDemo({ tracker: 'github', trackerState: 'rate-limited' })
  await openView(page, 'GitHub')
  await page.getByRole('button', { name: 'Read from GitHub' }).click()
  await expect(page.getByRole('alert')).toContainText('Try again in 25 minutes.')
  await page.clock.runFor('30:00')
  expect((await asked(page)).filter(command => command === 'read_tracker_issues')).toHaveLength(1)
})

test('the setup leads to the mapping', async ({ page, openDemo }) => {
  await openDemo({ tracker: 'none', trackerState: 'no-token' })
  await openView(page, 'Progress')
  await page.getByRole('button', { name: 'Choose a tracker' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('radio', { name: 'None' }).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(dialog.getByRole('radio', { name: 'Jira' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await dialog.getByLabel('Address', { exact: true }).fill('harbor.jira.example')
  await dialog.getByLabel('Project key').fill('HRB')
  await dialog.getByLabel('Email address of your account').fill('maya@harbor.example')
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await expect(dialog.getByRole('alert')).toContainText('must start with https://')
  await dialog.getByLabel('Address', { exact: true }).fill('https://harbor.jira.example')
  await dialog.getByLabel('Token').fill('not-a-real-token')
  await dialog.getByRole('button', { name: 'Continue' }).click()
  await dialog.getByRole('button', { name: 'Read from Jira' }).click()
  await dialog.getByRole('button', { name: 'Show the mapping' }).click()
  await expect(list(page).getByRole('button', { name: /HRB-101/ })).toBeVisible()
  const saved = await page.evaluate(() => JSON.stringify(window.localStorage))
  expect(saved).toContain('HRB')
  expect(saved).not.toContain('not-a-real-token')
})

test('the result of a comparison is not cut off in the narrow column', async ({ page, openDemo }) => {
  // As wide as the sample project in Learn, in a window of 1600 pixels
  await page.setViewportSize({ width: 1100, height: 900 })
  await openDemo({ tracker: 'jira' })
  await openView(page, 'Jira')
  await page.getByRole('button', { name: 'Read from Jira' }).click()
  const same = list(page).getByRole('button', { name: /HRB-102/ }).getByText('Same', { exact: true })
  await expect(same).toBeVisible()
  expect(await same.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  // Longer results end with an ellipsis if they do not fit.
  await page.setViewportSize({ width: 520, height: 900 })
  const cut = await list(page).evaluate(element => [...element.querySelectorAll('span')]
    .filter(span => span.scrollWidth > span.clientWidth + 1 && getComputedStyle(span).overflow === 'hidden' && (getComputedStyle(span).textOverflow !== 'ellipsis' || getComputedStyle(span).display.includes('flex')))
    .filter(span => !span.classList.contains('sr-only')).map(span => span.textContent))
  expect(cut).toEqual([])
})

test('fits a narrow window', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 520, height: 800 })
  await openDemo({ tracker: 'linear' })
  await openView(page, 'Linear')
  await page.getByRole('button', { name: 'Read from Linear' }).click()
  await list(page).getByRole('button', { name: /HAR-42/ }).click()
  await expect(details(page).getByRole('table')).toBeVisible()
  const overflow = await page.locator('[data-tour="tracker-main"]').evaluate(main =>
    [main, ...main.querySelectorAll('*')].filter(el => el.getBoundingClientRect().right > window.innerWidth + 1).length)
  expect(overflow).toBe(0)
})

test.describe('the guide', () => {
  const guide = (page: Page) => page.getByRole('dialog', { name: 'Connect an issue tracker' })

  test('shows the steps for the chosen server, with its address in links and commands', async ({ page, openDemo }) => {
    await openDemo({ tracker: 'none' })
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Task source' }).click()
    await page.getByRole('button', { name: 'Open the guide' }).click()
    await guide(page).getByRole('tab', { name: 'GitLab' }).click()
    await expect(guide(page).getByLabel('Address of your GitLab')).toHaveCount(0)
    await guide(page).getByRole('radio', { name: /^Self-managed or Dedicated/ }).check({ force: true })

    const token = guide(page).getByRole('button', { name: 'Create the token on your server' })
    await expect(token).toBeDisabled()
    await guide(page).getByLabel('Address of your GitLab').fill('https://company.example/gitlab/')
    await expect(token).toHaveAttribute('title', /^https:\/\/company\.example\/gitlab\/-\/user_settings\/personal_access_tokens\?/)
    await guide(page).getByText('Copy issues with bd', { exact: true }).click()
    await expect(guide(page).getByText('bd config set gitlab.url "https://company.example/gitlab"')).toBeVisible()
    expect(await asked(page)).toEqual([])

    // The settings are still there after the guide.
    await page.keyboard.press('Escape')
    await expect(guide(page)).toBeHidden()
    await expect(page.getByRole('button', { name: 'Open the guide' })).toBeFocused()
  })

  test('opens from the help and from an error, there with the causes', async ({ page, openDemo }) => {
    await openDemo({ tracker: 'github', trackerState: 'wrong-token' })
    await openView(page, 'GitHub')
    await page.getByRole('button', { name: 'Read from GitHub' }).click()
    await page.getByRole('button', { name: 'Causes and fixes' }).click()
    await expect(guide(page).getByText('GitHub does not accept the token')).toBeInViewport()
    await page.keyboard.press('Escape')

    await page.keyboard.press('F1')
    const help = page.getByRole('complementary', { name: 'Help' })
    await expect(help.getByRole('heading', { level: 2, name: 'Issues in Linear, Jira, GitHub or GitLab' })).toBeVisible()
    await help.getByRole('button', { name: 'Open the guide' }).click()
    await expect(guide(page).getByRole('tab', { name: 'GitHub' })).toHaveAttribute('aria-selected', 'true')
  })

  test('fits a narrow window', async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 480, height: 700 })
    await openDemo({ tracker: 'gitlab' })
    await openView(page, 'GitLab')
    await page.getByRole('button', { name: 'Setup', exact: true }).click()
    await page.getByRole('button', { name: 'Open the guide' }).click()
    for (const part of await guide(page).locator('summary').all()) await part.click()
    // Commands may scroll inside their own box.
    const outside = await guide(page).evaluate(dialog => [...dialog.querySelectorAll('p, li, h3, summary, input, button, label, table')]
      .filter(el => !el.closest('pre') && el.getBoundingClientRect().right > window.innerWidth + 1).map(el => el.outerHTML.slice(0, 120)))
    expect(outside).toEqual([])
  })
})
