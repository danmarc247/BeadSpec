import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { expect, issueRow, setup, test, walkSetup, typeText } from './demo'

const sample = (page: Page) => page.getByRole('dialog', { name: 'Sample project' })
const app = (page: Page) => page.frameLocator('iframe[title="BeadSpec+ with the sample project Harbor"]')

/** The sample starts a second app, which takes longer on a busy machine. */
const STARTED = { timeout: 45_000 }
test.describe.configure({ timeout: 120_000 })

async function openFromPalette(page: Page) {
  // The keys work once the project is open.
  await expect(page.locator('[data-issue-row]').first()).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await typeText(page, 'sample project')
  await expect(page.getByRole('option', { name: /Try the sample project/ })).toBeVisible()
  await page.keyboard.press('Enter')
}

async function expectSample(page: Page) {
  await expect(sample(page)).toContainText('Sample project Harbor. Nothing is saved, and your own projects are not affected.')
  await expect(app(page).getByRole('button', { name: 'Project: harbor' })).toBeVisible(STARTED)
  await expect(app(page).locator('[data-issue-row]').first()).toBeVisible(STARTED)
}

const ENTRIES: { from: string; query: Record<string, string>; open: (page: Page) => Promise<void>; back: string; returned: (page: Page) => Promise<void> }[] = [
  {
    from: 'the setup', query: { scenario: 'first-run', tools: 'missing' }, back: 'Back to the setup',
    open: async page => {
      await walkSetup(page, 'developer', 'Open a project', false)
      await setup(page).getByRole('button', { name: 'Try the sample project' }).click()
    },
    returned: page => expect(setup(page).getByRole('heading', { level: 1 })).toHaveText('Open a project'),
  },
  {
    from: 'the page without a project', query: { scenario: 'no-project' }, back: 'Back to BeadSpec+',
    open: page => page.getByRole('button', { name: 'Try the sample project' }).click(),
    returned: page => expect(page.getByRole('heading', { name: 'No project is open' })).toBeVisible(),
  },
  {
    from: 'a failed connection', query: { scenario: 'connect-error' }, back: 'Back to BeadSpec+',
    open: page => page.getByRole('button', { name: 'Open sample' }).click(),
    returned: page => expect(page.getByRole('heading', { name: 'Could not open harbor' })).toBeVisible(),
  },
  {
    from: 'the command palette', query: {}, back: 'Back to my project', open: openFromPalette,
    returned: page => expect(page.locator('[data-tour="start-here"]')).toBeVisible(),
  },
]

for (const { from, query, open, back, returned } of ENTRIES) {
  test(`opens from ${from}, and one click leads back`, async ({ page, openDemo }) => {
    await openDemo(query)
    await open(page)
    await expectSample(page)
    await sample(page).getByRole('button', { name: back }).click()
    await expect(sample(page)).toBeHidden()
    await returned(page)
  })
}

test('nothing reaches the own project, and every opening starts anew', async ({ page, openDemo }) => {
  await openDemo()
  await expect(issueRow(page, 'Reject overlapping').first()).toBeVisible()
  await openFromPalette(page)
  await expectSample(page)
  const before = await page.evaluate(() => window.__DEMO__!.calls.length)
  const claim = app(page).getByRole('button', { name: 'Claim', exact: true })
  const openIssue = async () => {
    await app(page).getByRole('navigation', { name: 'Main views' }).getByRole('button', { name: 'Ready', exact: true }).click()
    await app(page).locator('[data-issue-row="harbor-9k2.3"]').click()
  }
  await openIssue()
  await claim.click()
  await expect(claim).toBeHidden()
  const changed = await page.evaluate(from => window.__DEMO__!.calls.slice(from).map(call => call.command).filter(name => !/^(get|list|plugin:)/.test(name)), before)
  expect(changed).toEqual([])

  await sample(page).getByRole('button', { name: 'Start again' }).click()
  await openIssue()
  await expect(claim).toBeVisible(STARTED)
  await claim.click()
  await expect(claim).toBeHidden()

  await sample(page).getByRole('button', { name: 'Back to my project' }).click()
  await openFromPalette(page)
  await expectSample(page)
  await openIssue()
  await expect(claim).toBeVisible()
})

test('works with the keyboard alone', async ({ page, openDemo }) => {
  await openDemo()
  await openFromPalette(page)
  await expectSample(page)
  await expect(page.locator('iframe')).toBeFocused()
  // The sample does not offer itself again.
  await page.keyboard.press('ControlOrMeta+k')
  await expect(app(page).getByRole('combobox')).toBeFocused()
  await page.keyboard.type('sample project')
  await expect(app(page).getByRole('option', { name: /Try the sample project/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(sample(page)).toBeVisible()

  await page.keyboard.press('F6')
  const back = sample(page).getByRole('button', { name: 'Back to my project' })
  await expect(back).toBeFocused()
  await page.keyboard.press('F6')
  await expect(page.locator('iframe')).toBeFocused()
  await page.keyboard.press('F6')
  await page.keyboard.press('Enter')
  await expect(sample(page)).toBeHidden()
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`is readable in ${theme} and fits 720 px`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 800 })
    await openDemo({ theme })
    await openFromPalette(page)
    await expectSample(page)
    expect(await sample(page).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await expect(sample(page).getByRole('button', { name: 'Back to my project' })).toBeInViewport({ ratio: 1 })
    expect((await auditRegionContrast(page, '[data-tour="sample-project"]')).failures).toEqual([])
  })
}
