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
  await expect(packs(page).getByRole('listitem')).toHaveCount(11)
  await page.getByRole('textbox', { name: 'Search packs' }).fill('refinery')
  await expect(packs(page).getByRole('listitem')).toHaveCount(1)
  await pack(page, 'gastown').focus()
  await page.keyboard.press('Enter')
  await expect(title(page, 'gastown')).toBeFocused()
  await expect(page.getByText('Merges finished work.', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'All the time' })).toContainText('Agent mayor')
  await page.getByRole('button', { name: 'All packs' }).focus()
  await page.keyboard.press('Enter')
  await expect(pack(page, 'gastown')).toBeFocused()
  await expect(page.getByRole('textbox', { name: 'Search packs' })).toHaveValue('refinery')
})

test('the filters tell connections from teams of agents', async ({ page, openDemo }) => {
  await openPacks(page, openDemo)
  await page.getByRole('button', { name: 'Adds', exact: true }).click()
  await page.getByRole('checkbox', { name: /^Background services/ }).click()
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

const change = (page: Page) => page.getByRole('dialog')

test('a pack is added with the keyboard, shown in the city, and taken out again with Undo', async ({ page, openDemo }) => {
  await openPacks(page, openDemo)
  await pack(page, 'oversight-rig').click()
  await page.getByRole('button', { name: 'Add to port-city' }).focus()
  await page.keyboard.press('Enter')
  await change(page).getByRole('radio', { name: /^Only harbor/ }).focus()
  await page.keyboard.press('Space')
  await change(page).getByRole('button', { name: 'Show what changes' }).press('Enter')
  await expect(change(page).getByText('--rig harbor import add').first()).toBeVisible()
  await change(page).getByText('city.toml').click()
  await expect(change(page).getByText('[rigs.imports.oversight-rig]')).toBeVisible()
  const add = change(page).getByRole('button', { name: 'Add to port-city' })
  await expect(add).toBeDisabled()
  await change(page).getByRole('checkbox').press('Space')
  await add.press('Enter')
  await expect(change(page)).toHaveCount(0)
  await expect(page.getByText('Newest version')).toBeVisible()
  await page.getByRole('button', { name: 'All packs' }).click()
  await expect(page.getByText(/^Last change: oversight-rig added/)).toBeVisible()
  await page.getByRole('list', { name: 'Packs of this city' }).locator('xpath=..').getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText(/^Last change/)).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Packs of this city' })).not.toContainText('oversight-rig')
})

test('nothing runs before the question is answered', async ({ page, openDemo }) => {
  const made = () => page.evaluate(() => window.__DEMO__!.calls.filter(call => call.command === 'apply_pack_change').length)
  await openPacks(page, openDemo)
  await page.getByRole('button', { name: 'Remove superpowers, Only harbor' }).click()
  await expect(change(page).getByText('--rig harbor import remove superpowers')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(change(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Remove superpowers, Only harbor' })).toBeFocused()
  expect(await made()).toBe(0)
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`a change is readable and fits in 520 pixels, ${theme} theme`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 520, height: 768 })
    await openPacks(page, openDemo, { theme })
    await page.getByRole('button', { name: 'Update gascity, Whole city' }).click()
    await expect(change(page).getByRole('button', { name: 'Update to 0.1.7' })).toBeEnabled()
    await change(page).getByText('packs.lock').click()
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
    expect(await change(page).evaluate(el => [el, ...el.querySelectorAll('*')].filter(part => getComputedStyle(part).overflowY === 'auto').map(part => part.scrollWidth - part.clientWidth))).toEqual([0])
    await page.keyboard.press('Escape')
    await openPacks(page, openDemo, { theme, packs: 'refused' })
    await page.getByRole('button', { name: 'Update gascity, Whole city' }).click()
    await expect(change(page).getByText('The city could not start with this change')).toBeVisible()
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
  })
}

const PHONE = { width: 390, height: 844 }
/** How far the open tab and dialog are wider than the window lets them be. */
const tooWide = (page: Page) => page.evaluate(() => [...document.querySelectorAll('[role=tabpanel], [role=dialog]')].flatMap(part => [part, ...part.querySelectorAll('*')])
  .filter(part => ['auto', 'scroll'].includes(getComputedStyle(part).overflowY) || part.getAttribute('role') === 'tabpanel').map(part => part.scrollWidth - part.clientWidth).filter(more => more > 0))

test('a pack from a private repository asks for access, and the token stays out of the command', async ({ page, openDemo }) => {
  await page.setViewportSize(PHONE)
  await openPacks(page, openDemo)
  await page.getByRole('button', { name: 'Add from an address or folder…' }).click()
  await change(page).getByRole('button', { name: 'Show what changes' }).click()
  await expect(change(page).getByRole('alert')).toHaveText('Enter the address or folder of the pack first.')
  await change(page).getByLabel('Address or folder').fill('https://closed.example.org/harbor/tools.git')
  expect(await tooWide(page)).toEqual([])
  await page.keyboard.press('Enter')
  await change(page).getByRole('button', { name: 'Show what changes' }).click()
  await expect(change(page).getByText('The server does not give access to this pack')).toBeVisible()
  await change(page).getByRole('button', { name: 'Add access…' }).click()
  await expect(change(page).getByLabel('Server, or server and path')).toHaveValue('closed.example.org')
  await change(page).getByLabel('Token', { exact: true }).last().fill('secret-token')
  expect(await tooWide(page)).toEqual([])
  await change(page).getByRole('button', { name: 'Review…' }).click()
  await expect(change(page).getByText('The command contains no token.')).toBeVisible()
  const asked = await page.evaluate(() => JSON.stringify(window.__DEMO__!.calls.filter(call => call.command.includes('cli_command'))))
  expect(asked).not.toContain('secret-token')
})

test('own registries, access entries and publish requests can be read on a phone', async ({ page, openDemo }) => {
  await page.setViewportSize(PHONE)
  await openPacks(page, openDemo)
  await page.getByText('Registries (2)').click()
  await expect(page.getByRole('list', { name: 'Registries' })).toContainText('https://packs.example.org/registry.toml')
  await page.getByText('Access to private repositories').click()
  await expect(page.getByRole('list', { name: 'Access entries' })).toContainText('Environment variable HARBOR_PACKS_TOKEN')
  await page.getByText('Publish a pack', { exact: true }).click()
  await page.getByRole('button', { name: 'Show account and requests' }).click()
  await page.getByRole('group', { name: 'Publish requests' }).getByText('Your answer is needed').click()
  await expect(page.getByText('Please say in the readme which logs the agent reads.')).toBeVisible()
  await page.getByText('More options').click()
  expect(await tooWide(page)).toEqual([])
  expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
})

async function openSettings(page: Page, openDemo: (query?: DemoQuery) => Promise<void>, query?: DemoQuery) {
  await openDemo(query)
  await openView(page, 'Gas City')
  await openTab(page, 'Settings')
}

test('a setting is changed with the keyboard, shown with its file, and taken back', async ({ page, openDemo }) => {
  await openSettings(page, openDemo)
  await page.getByRole('button', { name: 'Change Runtime' }).press('Enter')
  await change(page).getByLabel('Time to start an agent').fill('2m')
  await page.keyboard.press('Enter')
  await change(page).getByText('city.toml').first().click()
  await expect(change(page).getByText('session.startup_timeout = "2m"')).toBeVisible()
  await change(page).getByRole('button', { name: 'Save' }).press('Enter')
  await expect(change(page)).toHaveCount(0)
  await expect(page.getByText(/^Last change: Runtime changed/)).toBeVisible()
  await expect(page.getByText('2m city.toml')).toBeVisible()
  await page.getByRole('tabpanel').getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('90s city.toml')).toBeVisible()
})

test('a patch is added for an agent of a pack', async ({ page, openDemo }) => {
  await page.setViewportSize(PHONE)
  await openSettings(page, openDemo)
  await page.getByRole('button', { name: 'Add a patch…' }).click()
  await change(page).getByLabel('Which one').selectOption('mayor')
  await change(page).getByLabel('End after no activity').fill('30m')
  expect(await tooWide(page)).toEqual([])
  await change(page).getByRole('button', { name: 'Show what changes' }).click()
  await change(page).getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('list', { name: 'Patches' })).toContainText('Agent mayor')
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the settings are readable and fit on a phone, ${theme} theme`, async ({ page, openDemo }) => {
    await page.setViewportSize(PHONE)
    await openSettings(page, openDemo, { theme })
    await expect(page.getByRole('heading', { name: 'Where values come from' })).toBeVisible()
    await page.getByLabel('Find an agent, a setting or a file').fill('polecat')
    await expect(page.getByText('env.HARBOR_TOKEN')).toBeVisible()
    expect(await tooWide(page)).toEqual([])
    expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
    await page.getByRole('button', { name: 'Change Runtime' }).click()
    await expect(change(page).getByLabel('Runtime', { exact: true })).toBeVisible()
    expect(await tooWide(page)).toEqual([])
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
  })
}
