import type { Page } from '@playwright/test'
import { expect, mainNav, openTab, openView, test } from './demo'

const bar = (page: Page) => page.locator('[data-tour="view-filters"]')
const cards = (page: Page) => page.locator('[data-formula]')

test('formulas can be found, filtered and cleared with the keyboard alone', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Health')
  await openTab(page, 'Formulas')
  await expect(cards(page)).toHaveCount(7)

  await page.getByRole('textbox', { name: 'Search formulas' }).focus()
  await page.keyboard.type('re')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Type' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('checkbox', { name: 'Workflow, 4' })).toBeFocused()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Space')
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(2)

  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Type, 2 selected' })).toBeFocused()
  await expect(bar(page).getByRole('list', { name: 'Active filters' }).getByRole('listitem')).toHaveText(['Type: Workflow', 'Type: Expansion'])
  await expect(bar(page).getByRole('status')).toHaveText(/^\d of 7 formulas$/)

  await bar(page).getByRole('button', { name: 'Clear all' }).press('Enter')
  await expect(cards(page)).toHaveCount(7)
  await expect(page.getByRole('textbox', { name: 'Search formulas' })).toBeFocused()
})

test('a list hidden by filters does not look empty', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Activity')
  await page.getByRole('textbox', { name: 'Search events' }).fill('no such event')
  await expect(page.getByText('Nothing matches these filters')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('GitNexus index refreshed').first()).toBeVisible()

  await openDemo({ scenario: 'empty' })
  await openView(page, 'Activity')
  await expect(page.getByText('No activity yet')).toBeVisible()
  await expect(bar(page)).toHaveCount(0)
})

test('filters stay with their project and view', async ({ page, openDemo }) => {
  const search = page.getByRole('textbox', { name: 'Search events' })
  const switcher = (project: string) => page.getByRole('button', { name: `Project: ${project}` })
  const switchProject = async (from: string, to: string) => {
    await switcher(from).click()
    await page.getByRole('button', { name: to, exact: true }).click()
    await expect(switcher(to)).toBeVisible()
    await expect(switcher(from)).toHaveCount(0)
  }
  await openDemo()
  await openView(page, 'Activity')
  await search.fill('maya')

  await openView(page, 'Health')
  await openView(page, 'Activity')
  await expect(search).toHaveValue('maya')

  await switchProject('harbor', 'tidepool')
  await openView(page, 'Activity')
  await expect(search).toHaveValue('')
  await switchProject('tidepool', 'harbor')
  await openView(page, 'Activity')
  await expect(search).toHaveValue('maya')
})

test('a date can be typed, also with one digit too many', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Activity')
  await page.getByRole('button', { name: 'When', exact: true }).click()
  const from = page.getByRole('textbox', { name: 'From' })
  await from.focus()
  await page.keyboard.type('01022026')
  await expect(from).toHaveValue('2026-01-02')
  await expect(page.getByRole('button', { name: 'Remove filter When: From Jan 2, 2026' })).toBeVisible()
  await page.keyboard.type('7')
  await expect(from).not.toHaveValue('')
})

test('the filter bar wraps in a narrow window', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 520, height: 800 })
  await openDemo()
  await mainNav(page).getByRole('button', { name: 'Activity' }).click()
  await page.getByRole('button', { name: 'Event', exact: true }).click()
  for (const option of await page.getByRole('checkbox').all()) await option.click()

  const menu = (await page.getByRole('dialog', { name: 'Event' }).boundingBox())!
  expect(menu.x).toBeGreaterThanOrEqual(0)
  expect(menu.x + menu.width).toBeLessThanOrEqual(520)
  await page.keyboard.press('Escape')

  const outside = await bar(page).evaluate(element => {
    const { left, right } = element.getBoundingClientRect()
    return [...element.querySelectorAll('button, input')]
      .filter(control => control.getBoundingClientRect().left < left || control.getBoundingClientRect().right > right)
      .map(control => control.textContent)
  })
  expect(outside).toEqual([])
  expect((await bar(page).boundingBox())!.width).toBeLessThanOrEqual(520)
})

const SAME_BAR = [
  { view: 'Progress', noun: 'plans and groups' },
  { view: 'OpenSpec', noun: 'changes' },
  { view: 'Code flows', noun: 'flows' },
  { view: 'Health', tab: 'Reviews', noun: 'reviews' },
  { view: 'Health', tab: 'Sessions', noun: 'sessions' },
  { view: 'Health', tab: 'Worker findings', noun: 'findings' },
]

for (const { view, tab, noun } of SAME_BAR) {
  test(`${tab ?? view} has the shared search, which stays after a change of view and fits a narrow window`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 720 })
    await openDemo()
    const open = async () => {
      await openView(page, view)
      if (tab) await openTab(page, tab)
    }
    const search = page.getByRole('textbox', { name: `Search ${noun}` })
    await open()
    await expect(bar(page)).toBeVisible()
    expect(await bar(page).evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)

    await search.fill('no such thing')
    await expect(bar(page).getByRole('status')).toHaveText(new RegExp(`^0 of \\d+ ${noun}$`))
    await expect(page.getByText('Nothing matches these filters')).toBeVisible()
    await openView(page, 'All')
    await open()
    await expect(search).toHaveValue('no such thing')

    await page.getByRole('button', { name: 'Clear filters' }).press('Enter')
    await expect(search).toHaveValue('')
    await expect(search).toBeFocused()
  })
}
