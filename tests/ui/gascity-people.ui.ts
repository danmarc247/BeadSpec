import type { Page } from '@playwright/test'
import { expect, openTab, openView, test } from './demo'
import { accessibilityProblems } from './accessibility'

const sent = (page: Page, command: string) => page.evaluate(name =>
  window.__DEMO__!.calls.filter(call => call.command === name).map(call => call.args), command)
const pastTheEdge = (page: Page) => page.evaluate(() => {
  const dialog = [...document.querySelectorAll('[role=dialog]')].pop() ?? document.querySelector('[data-tour=gas-city]')!
  return dialog.scrollWidth - dialog.clientWidth
})

async function openCity(page: Page, tab: string) {
  await openView(page, 'Gas City')
  await openTab(page, tab)
}

test('starts a session of a provider with a first message, and shows it', async ({ page, openDemo }) => {
  await openDemo()
  await openCity(page, 'Agents')
  await page.getByRole('button', { name: 'Start a session…' }).first().press('Enter')
  const form = page.getByRole('dialog', { name: 'Start a session' })
  await form.getByLabel('Who works').selectOption({ label: 'Claude Code' })
  await expect(form.getByText('This uses your Claude Code account and can cost money.')).toBeVisible()
  await form.getByLabel('First message (optional)').fill('Read the open issues')
  await form.getByLabel('Title (optional)').fill('Morning review')
  await form.getByText('More options').click()
  await expect(form.getByText(/without asking/)).toBeVisible()
  await form.getByLabel('Permission Mode').selectOption({ label: 'Plan mode' })
  await expect(form.getByText(/without asking/)).toHaveCount(0)
  await form.getByRole('button', { name: 'Start session' }).click()
  expect(await sent(page, 'start_city_session')).toMatchObject([{
    session: { source: 'provider', name: 'claude', title: 'Morning review', message: 'Read the open issues', options: { permission_mode: 'plan' } },
  }])
  await expect(page.getByRole('dialog', { name: 'Morning review' }).getByText('Read the open issues')).toBeVisible()
})

test('asks before a conversation starts over, and opens the terminal of an agent', async ({ page, openDemo }) => {
  await openDemo()
  await openCity(page, 'Agents')
  await page.getByRole('button', { name: 'Look at the session of mayor' }).click()
  await page.getByRole('button', { name: 'More for this session' }).click()
  await page.getByRole('menuitem', { name: 'Start over…' }).click()
  await expect(page.getByText(/no longer knows what was said before/)).toBeVisible()
  await expect(page.getByText('gc session reset pc-mayor', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  const session = page.getByRole('dialog', { name: 'mayor' })
  await session.getByRole('tab', { name: 'Terminal' }).click()
  await session.getByRole('button', { name: 'Open its terminal… (mayor)' }).click()
  await expect(page.getByText('gc session attach pc-mayor', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open terminal' })).toBeVisible()
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the new forms fit a phone and are accessible in ${theme}`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openDemo({ theme })
    await openCity(page, 'Agents')
    expect(await pastTheEdge(page)).toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: 'Start a session…' }).first().click()
    await page.getByRole('dialog').getByLabel('Who works').selectOption({ label: 'Claude Code' })
    await page.getByRole('dialog').getByText('More options').click()
    expect(await pastTheEdge(page)).toBeLessThanOrEqual(0)
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
  })
}

test('signs in to a provider and changes what its sessions start with', async ({ page, openDemo }) => {
  await openDemo()
  await openCity(page, 'Health')
  await page.getByRole('button', { name: 'Providers', exact: true }).click()
  await page.getByRole('button', { name: 'Sign in to Codex' }).press('Enter')
  await expect(page.getByText(/sign-in of Codex is open in your terminal/)).toBeVisible()
  await page.getByRole('button', { name: 'Change defaults of Claude Code' }).click()
  await page.getByRole('dialog').getByLabel('Permission Mode').selectOption({ label: 'Plan mode' })
  await page.getByRole('button', { name: 'Save defaults' }).click()
  await expect(page.getByRole('listitem', { name: 'Claude Code' }).getByText(/Permission Mode: Plan mode/)).toBeVisible()
  expect(await sent(page, 'set_provider_defaults')).toMatchObject([{ provider: 'claude', values: { permission_mode: 'plan' } }])
})

test('creates a paused agent, and adds a project from an address', async ({ page, openDemo }) => {
  await openDemo()
  await openCity(page, 'Agents')
  await expect(page.getByText('1 reminder was not delivered')).toBeVisible()
  await page.getByRole('button', { name: 'Create an agent…' }).click()
  const form = page.getByRole('dialog', { name: 'Create an agent' })
  await form.getByLabel('Name').fill('tester')
  await form.getByLabel('Instructions (optional)').fill('Test every change.')
  await form.getByLabel(/^Start paused/).check()
  await form.getByRole('button', { name: 'Create agent' }).click()
  await expect(page.getByText('tester was added and is paused.')).toBeVisible()
  await openTab(page, 'Rigs')
  await page.getByRole('button', { name: 'Add a project…' }).click()
  const rig = page.getByRole('dialog', { name: /^Add a project/ })
  await rig.getByText('A git address').click()
  await rig.getByRole('textbox', { name: 'Git address' }).fill('https://example.org/lighthouse.git')
  await rig.getByLabel('Name', { exact: true }).fill('lighthouse')
  await rig.getByRole('button', { name: 'Copy and add' }).click()
  await expect(rig.getByText('lighthouse was copied and added.')).toBeVisible()
})

test('older messages stay in place when they are added', async ({ page, openDemo }) => {
  await openDemo()
  await openCity(page, 'Agents')
  await page.getByRole('button', { name: 'Look at the session of mayor' }).click()
  const session = page.getByRole('dialog', { name: 'mayor' })
  await session.getByRole('button', { name: 'Show older messages' }).click()
  await expect(session.getByText('Which project should the city start with?')).toBeAttached()
  await expect(session.getByRole('button', { name: 'Show older messages' })).toHaveCount(0)
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`providers, rigs, mail and helpers fit a phone in ${theme}`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openDemo({ theme })
    await openCity(page, 'Health')
    await page.getByRole('button', { name: 'Providers', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Sign in to Codex' })).toBeVisible()
    await page.getByText('Use an API key instead of signing in').click()
    expect(await pastTheEdge(page)).toBeLessThanOrEqual(0)
    expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
    await openTab(page, 'Mail')
    await page.getByRole('button', { name: 'Select', exact: true }).click()
    await page.getByRole('button', { name: 'Select all' }).click()
    expect(await pastTheEdge(page)).toBeLessThanOrEqual(0)
    expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
    await openTab(page, 'Rigs')
    await page.getByText('Change this rig').first().click()
    expect(await pastTheEdge(page)).toBeLessThanOrEqual(0)
    expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
    await page.getByRole('button', { name: 'Add a project…' }).click()
    await page.getByRole('dialog').getByText('More options').click()
    expect(await pastTheEdge(page)).toBeLessThanOrEqual(0)
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
  })
}
