import type { Page } from '@playwright/test'
import { accessibilityProblems, problemsInBothThemes } from './accessibility'
import { expect, issueRow, openTab, openView, still, test } from './demo'

const dialog = (page: Page) => page.getByRole('dialog')
const called = (page: Page, command: string) => page.evaluate(name => window.__DEMO__!.calls.filter(call => call.command === name).map(call => call.args), command)
const openCity = async (page: Page, tab: string) => { await openView(page, 'Gas City'); await openTab(page, tab) }
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  for (const part of await page.locator('[role=dialog], [role=tabpanel]').all()) {
    expect(await part.evaluate(el => el.scrollWidth - el.clientWidth), await part.evaluate(el => {
      const right = el.getBoundingClientRect().right
      return [...el.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > right + 1).map(e => e.outerHTML.slice(0, 200)).join(String.fromCharCode(10))
    })).toBe(0)
  }
}
/** Goes on to the question, which names the command, and back out without running it. */
async function asks(page: Page, command: string, ...texts: string[]) {
  await expect(dialog(page).getByText(command)).toBeVisible()
  for (const text of texts) await expect(dialog(page)).toContainText(text)
  await fits(page)
  expect(await called(page, 'run_cli_command')).toEqual([])
}

for (const [name, viewport] of Object.entries({ 'a computer': { width: 1280, height: 800 }, 'a phone': { width: 390, height: 844 } })) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport })

    test('an order asks for its arguments', async ({ page, openDemo }) => {
      await openDemo()
      await openCity(page, 'Orders')
      await page.getByRole('button', { name: 'Run now… nightly-tests' }).click()
      const run = dialog(page).getByRole('button', { name: 'Run now' })
      await expect(run).toBeDisabled()
      await dialog(page).getByLabel('suite (required)').fill('slow tests')
      await expect(dialog(page)).toContainText('suite=slow tests')
      await fits(page)
      await run.click()
      await expect(page.getByRole('dialog', { name: 'nightly-tests has started' })).toBeVisible()
      expect(await called(page, 'run_city_order')).toMatchObject([{ vars: { suite: 'slow tests' } }])
    })

    test('waits are continued or cancelled, and an ended loop is retried', async ({ page, openDemo }) => {
      await openDemo()
      await openCity(page, 'Waits')
      const ended = page.getByRole('region', { name: 'Ended loops' })
      await expect(ended).toContainText('the limit was reached and the check did not pass')
      await fits(page)
      expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
      await page.getByRole('button', { name: /^Continue now…/ }).click()
      await asks(page, 'wait ready harbor-w1', 'can cost money')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: /^Cancel wait…/ }).click()
      await asks(page, 'wait cancel harbor-w1')
      await page.keyboard.press('Escape')
      await ended.getByRole('button', { name: /^Retry…/ }).click()
      await expect(dialog(page)).toContainText('can cost money')
      await dialog(page).getByRole('textbox').fill('3')
      await dialog(page).getByRole('button', { name: 'Review…' }).click()
      await asks(page, 'converge retry')
    })

    test('a convoy is created with its settings', async ({ page, openDemo }) => {
      await openDemo()
      await openCity(page, 'Convoys')
      await page.getByRole('button', { name: 'Create convoy…' }).click()
      await dialog(page).getByRole('textbox', { name: 'Name' }).fill('Harbor map')
      await dialog(page).getByRole('textbox', { name: 'Target branch' }).fill('feat/map')
      await dialog(page).getByRole('combobox', { name: 'Merge method' }).selectOption('mr')
      await still(page)
      expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
      await fits(page)
      await dialog(page).getByRole('button', { name: 'Review…' }).click()
      await asks(page, 'convoy create', 'feat/map')
    })

    test('issues without an agent are sent within their convoy, and leftovers are shown before they are removed', async ({ page, openDemo }) => {
      await openDemo()
      await openCity(page, 'Convoys')
      await expect(page.getByText('Issues without an agent')).toBeVisible()
      await fits(page)
      await page.getByRole('button', { name: /^Send…/ }).click()
      await expect(page.getByRole('dialog', { name: /^Send to Gas City/ })).toBeVisible()
      await page.keyboard.press('Escape')
      await page.getByText('Clean up after an issue').click()
      await page.getByRole('button', { name: 'Find runs of an issue…' }).click()
      await expect(dialog(page)).toContainText('Nothing is changed in this step.')
      await expect(dialog(page).getByRole('button', { name: 'Delete runs…' })).toHaveCount(0)
      await fits(page)
    })

    test('a formula is previewed and started, and a new one is checked, saved and deleted', async ({ page, openDemo }) => {
      await openDemo()
      await openCity(page, 'Formulas')
      await page.getByText('fix-and-review').first().click()
      await page.getByRole('button', { name: 'Show runs of fix-and-review' }).click()
      await fits(page)
      await page.getByRole('button', { name: 'Preview and start… fix-and-review' }).click()
      await dialog(page).getByLabel('branch (required)').fill('main')
      await dialog(page).getByRole('button', { name: 'Preview steps' }).click()
      await expect(dialog(page).getByRole('status', { name: 'Steps' })).toContainText('Fix it on main')
      await expect(dialog(page).getByText('Fix it on main', { exact: true })).toBeInViewport()
      await fits(page)
      expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
      await dialog(page).getByRole('button', { name: 'Create work items…' }).click()
      await asks(page, 'gc formula cook', 'can cost money')
      await dialog(page).getByRole('button', { name: 'Cancel' }).click()
      await dialog(page).getByLabel('Agent').selectOption({ index: 1 })
      await dialog(page).getByRole('button', { name: 'Start…' }).click()
      await asks(page, 'sling', 'can cost money')
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      await expect(dialog(page)).toHaveCount(0)

      await page.getByRole('button', { name: 'New formula…' }).click()
      await dialog(page).getByRole('textbox', { name: 'Name' }).fill('tidy-up')
      await dialog(page).getByRole('button', { name: 'Check' }).click()
      await expect(dialog(page).getByText('No errors were found.')).toBeVisible()
      await fits(page)
      await dialog(page).getByRole('button', { name: 'Review save…' }).click()
      await dialog(page).getByRole('button', { name: 'Confirm save' }).click()
      await page.getByText('tidy-up').first().click()
      await page.getByRole('button', { name: 'Delete… tidy-up' }).click()
      await dialog(page).getByRole('button', { name: 'Delete formula' }).click()
      await expect(page.getByText('tidy-up')).toHaveCount(0)
    })
  })
}

test('selected issues become a convoy', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'All')
  await issueRow(page, 'Outdated image decoder has a known vulnerability').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Create convoy…' }).click()
  await expect(dialog(page).getByRole('textbox', { name: 'Name' })).toHaveValue('Outdated image decoder has a known vulnerability')
  await expect(dialog(page).getByRole('region', { name: 'Issues' }).getByRole('listitem')).toHaveCount(1)
})

test('a run shows its cost, and is previewed before it is cleaned up', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Gas City')
  await expect(page.getByText(/^Cost \$/).first()).toBeVisible()
  await page.getByRole('button', { name: /^Steps of/ }).click()
  await page.getByRole('button', { name: /^Clean up…/ }).click()
  await expect(dialog(page)).toContainText('convoy delete')
  expect((await called(page, 'preview_cli_command')).pop()).toMatchObject({ request: { command: ['convoy', 'delete'], flags: [] } })
})

test('the new views are readable in both kinds of theme', async ({ page, openDemo }) => {
  await openDemo({ theme: 'system' })
  for (const tab of ['Orders', 'Waits', 'Convoys', 'Formulas']) {
    await openCity(page, tab)
    expect(await problemsInBothThemes(page), tab).toEqual([])
  }
})
