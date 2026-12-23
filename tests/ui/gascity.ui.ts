import type { Page } from '@playwright/test'
import { expect, openTab, openView, test } from './demo'

const pastTheEdge = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test('the overview says what runs, what needs you and what is stuck', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Gas City')
  await expect(page.getByText('One thing needs you, 1 agent is working on a bead, 1 is stuck')).toBeVisible()
  await expect(page.getByText('Email or text message for skippers?')).toBeVisible()
  await expect(page.getByText('harbor/coder-2 is not getting started')).toBeVisible()
  await expect(page.getByText('Order refresh-tide-tables did not succeed')).toBeVisible()
})

test('leads from an agent to the bead it works on', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Gas City')
  await openTab(page, 'Agents')
  await page.getByRole('button', { name: 'Open Show the berth number in the reservation email, harbor-t1a' }).click()
  await expect(page.getByRole('tab', { name: 'Dependencies' })).toBeVisible()
  await expect(page.getByText('harbor/coder-1').first()).toBeVisible()
})

test('the tabs work with the arrow keys and fit in a narrow window', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await openDemo()
  await openView(page, 'Gas City')
  await page.getByRole('tab', { name: 'Overview' }).focus()
  for (const [name, text] of [
    ['Agents', 'Reads every change before it is merged'],
    ['Rigs', 'tidepool'],
    ['Convoys', 'Clearer messages for skippers'],
    ['Orders', 'Run the slow tests and file a bead for each failure'],
    ['Mail', 'Text messages need a paid provider.'],
    ['Activity', 'The tide service answered 503'],
    ['What is Gas City?', 'How the parts fit together'],
  ]) {
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel').getByText(text).first()).toBeVisible()
    expect(await pastTheEdge(page), `${name} is wider than the window`).toBe(0)
  }
})

test('remains usable in a 520px window across every tab', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 520, height: 768 })
  await openDemo()
  await openView(page, 'Gas City')
  for (const [name, text] of [
    ['Overview', '1 agent is working on a bead, 1 is stuck'],
    ['Agents', 'Reads every change before it is merged'],
    ['Rigs', 'tidepool'],
    ['Convoys', 'Clearer messages for skippers'],
    ['Orders', 'Run the slow tests and file a bead for each failure'],
    ['Mail', 'Text messages need a paid provider.'],
    ['Activity', 'The tide service answered 503'],
    ['What is Gas City?', 'How the parts fit together'],
  ]) {
    await openTab(page, name)
    const panel = page.getByRole('tabpanel')
    await expect(panel.getByText(text).first()).toBeVisible()
    const overflow = await panel.evaluate(el => el.scrollWidth - el.clientWidth)
    expect(overflow, `${name} overflows at 520px`).toBe(0)
  }
})

test('starts nothing in a city that is off until asked', async ({ page, openDemo }) => {
  const asked = () => page.evaluate(() => window.__DEMO__!.calls.filter(call => call.args.loadDetails === true).map(call => call.command))
  await openDemo({ gascity: 'off' })
  await openView(page, 'Gas City')
  await expect(page.getByText('Gas City is not running')).toBeVisible()
  await expect(page.getByText('gc start /home/dev/port-city')).toBeVisible()
  expect(await asked()).toEqual([])
  await page.getByRole('button', { name: 'Load the overview' }).click()
  await expect(page.getByText('The rest is only checked while the city runs.')).toBeVisible()
  expect(await asked()).toContain('get_city_overview')
})

for (const [gascity, text] of [
  ['starting', 'The city is starting'],
  ['none', 'You have no city yet'],
  ['not-installed', 'brew install gascity'],
]) {
  test(`explains itself when the city is ${gascity}`, async ({ page, openDemo }) => {
    await openDemo({ gascity })
    await openView(page, 'Gas City')
    await expect(page.getByText(text).first()).toBeVisible()
  })
}
