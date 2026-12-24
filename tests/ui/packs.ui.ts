import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { expect, openTab, openView, test, type DemoQuery } from './demo'

const packs = (page: Page) => page.getByRole('list', { name: 'Packs', exact: true })
const pack = (page: Page, name: string) => packs(page).getByRole('button', { name, exact: true })
const title = (page: Page, name: string) => page.getByRole('heading', { level: 2, name, exact: true })

async function openPacks(page: Page, openDemo: (query?: DemoQuery) => Promise<void>, query?: DemoQuery) {
  await openDemo(query)
  await openView(page, 'Gas City')
  await openTab(page, 'Packs')
}

test('a pack is found by what it contains, read and left again with the keyboard', async ({ page, openDemo }) => {
  await openPacks(page, openDemo)
  await expect(packs(page).getByRole('listitem')).toHaveCount(10)
  await page.getByRole('textbox', { name: 'Search packs' }).fill('refinery')
  await expect(packs(page).getByRole('listitem')).toHaveCount(1)
  await pack(page, 'gastown').focus()
  await page.keyboard.press('Enter')
  await expect(title(page, 'gastown')).toBeFocused()
  await expect(page.getByText('Merges finished work.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'All the time' })).toContainText('Agent mayor')
  await page.getByRole('button', { name: 'All packs' }).focus()
  await page.keyboard.press('Enter')
  await expect(pack(page, 'gastown')).toBeFocused()
  await expect(page.getByRole('textbox', { name: 'Search packs' })).toHaveValue('refinery')
})

test('the filters tell connections from teams of agents', async ({ page, openDemo }) => {
  await openPacks(page, openDemo)
  await page.getByRole('button', { name: 'Adds', exact: true }).click()
  await page.getByRole('option', { name: /Background services/ }).click()
  await page.keyboard.press('Escape')
  await expect(packs(page).getByRole('button')).toHaveCount(3)
  await expect(pack(page, 'discord')).toBeVisible()
})

test('the registry can be read before there is a city', async ({ page, openDemo }) => {
  await openDemo({ gascity: 'none' })
  await openView(page, 'Gas City')
  await page.getByRole('button', { name: 'Look at the packs' }).click()
  await expect(page.getByText('There is no city yet to add a pack to.')).toBeVisible()
  await pack(page, 'slack-full').click()
  await expect(page.getByText('gc --city ~/my-city import add')).toBeVisible()
  await page.getByRole('button', { name: 'All packs' }).click()
  await page.getByRole('button', { name: 'Set up Gas City' }).click()
  await expect(page.getByText('You have no city yet').first()).toBeVisible()
})

test('without a connection and without a saved list, the page says what still works', async ({ page, openDemo }) => {
  await openPacks(page, openDemo, { packs: 'unreachable' })
  await expect(page.getByText('The list of packs is not available')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Packs of this city' })).toBeVisible()
})

for (const width of [520, 720]) {
  test(`the list and a pack fit in ${width} pixels`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width, height: 768 })
    await openPacks(page, openDemo)
    const tooWide = () => page.getByRole('tabpanel').evaluate(panel => panel.scrollWidth - panel.clientWidth)
    await expect(pack(page, 'slack-full')).toBeVisible()
    expect(await tooWide()).toBe(0)
    await pack(page, 'slack-full').click()
    await expect(title(page, 'slack-full')).toBeVisible()
    expect(await tooWide()).toBe(0)
  })
}

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`packs are readable, ${theme} theme`, async ({ page, openDemo }) => {
    await openPacks(page, openDemo, { theme, packs: 'broken' })
    await expect(pack(page, 'gastown')).toBeVisible()
    expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
    await pack(page, 'gastown').click()
    await expect(title(page, 'gastown')).toBeVisible()
    expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
  })
}
