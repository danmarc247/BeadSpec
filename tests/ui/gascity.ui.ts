import type { Page } from '@playwright/test'
import { expect, openTab, openView, test } from './demo'
import { accessibilityProblems } from './accessibility'
import { auditRegionContrast } from './contrast'

const pastTheEdge = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test('the overview says what runs, what needs you and what is stuck', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Gas City')
  await expect(page.getByText('2 things need you, 1 agent is working on a bead, 2 are stuck')).toBeVisible()
  await expect(page.getByText('Email or text message for skippers?')).toBeVisible()
  await expect(page.getByText('harbor/coder-2 is not getting started')).toBeVisible()
  await expect(page.getByText('Order refresh-tide-tables did not succeed')).toBeVisible()
  await expect(page.getByText('By session (estimated)')).toBeVisible()
})

test('a stuck city shows its problems first, a calm one goes straight to the map', async ({ page, openDemo }) => {
  const top = async (area: string) => (await page.locator(`[data-tour=${area}]`).boundingBox())!
  await openDemo({ gascity: 'stuck' })
  await openView(page, 'Gas City')
  await expect(page.getByText('tidepool/coder-1 asks for permission')).toBeVisible()
  expect((await top('gas-city-needs-you')).height).toBeGreaterThan(150)
  expect((await top('gas-city-map')).y).toBeGreaterThan((await top('gas-city-needs-you')).y)
  await openDemo({ gascity: 'busy' })
  await openView(page, 'Gas City')
  await expect(page.getByText('Nothing is waiting for you.')).toBeVisible()
  expect((await top('gas-city-needs-you')).height).toBeLessThan(40)
  const agents = page.getByRole('list', { name: 'Agents of harbor' }).getByRole('listitem')
  await expect(agents).toHaveCount(6)
  await expect(agents.last()).toContainText('Idle')
  await page.getByRole('button', { name: /^Beads finished/ }).click()
  await expect(page.getByRole('tab', { name: 'Activity' })).toHaveAttribute('aria-selected', 'true')
})

test('the parts of the overview share their edges and fit, in every density', async ({ page, openDemo }) => {
  for (const width of [1440, 720, 520]) {
    await page.setViewportSize({ width, height: 900 })
    for (const density of ['compact', 'default', 'comfortable']) {
      await openDemo({ gascity: 'stuck', density })
      await openView(page, 'Gas City')
      const panel = page.getByRole('tabpanel')
      await expect(panel.getByText('Agent time')).toBeVisible()
      const edges = await Promise.all([
        page.getByRole('heading', { name: 'port-city' }), panel.getByText('3 things need you'), panel.locator('[data-tour=gas-city-map]'),
      ].map(async part => Math.round((await part.boundingBox())!.x)))
      expect(new Set(edges).size, `${density} at ${width}: ${edges.join(', ')}`).toBe(1)
      expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth), `${density} at ${width}`).toBe(0)
    }
  }
})

test('a task that no agent starts on is listed once, with causes, and its agent is not called idle', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 520, height: 768 })
  await openDemo()
  await openView(page, 'Gas City')
  await expect(page.getByText('harbor-h1w is not picked up')).toHaveCount(1)
  await page.getByText('Likely causes and what to do').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('The worker cannot read its tasks')).toBeVisible()
  expect(await pastTheEdge(page)).toBe(0)
  await openTab(page, 'Agents')
  await expect(page.getByRole('listitem').filter({ hasText: 'Tries out changes' })).toContainText('Stuck')
})

test('the same mail from one agent is one entry', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Gas City')
  await openTab(page, 'Mail')
  await expect(page.getByRole('button', { name: /BLOCKED: Cannot commit/ })).toHaveCount(1)
  await expect(page.getByText('tidepool/coder-1 to you, 3 times')).toBeVisible()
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
    ['Formulas', 'Fix an issue and ask another agent to review it.'],
    ['Waits & loops', 'Sessions resume when'],
    ['Health', 'City health'],
    ['Mail', 'Text messages need a paid provider.'],
    ['Packs', 'is a ready-made addition to a city'],
    ['Settings', 'These values are in the files of the city.'],
    ['Activity', 'The tide service answered 503'],
    ['Remote cities', 'Saved contexts'],
    ['Computer', 'Background service'],
    ['All commands', 'Show commands for agents'],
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
    ['Overview', '1 agent is working on a bead, 2 are stuck'],
    ['Agents', 'Reads every change before it is merged'],
    ['Rigs', 'tidepool'],
    ['Convoys', 'Clearer messages for skippers'],
    ['Orders', 'Run the slow tests and file a bead for each failure'],
    ['Formulas', 'Fix an issue and ask another agent to review it.'],
    ['Waits & loops', 'Sessions resume when'],
    ['Health', 'City health'],
    ['Mail', 'Text messages need a paid provider.'],
    ['Packs', 'is a ready-made addition to a city'],
    ['Settings', 'These values are in the files of the city.'],
    ['Activity', 'The tide service answered 503'],
    ['Remote cities', 'Saved contexts'],
    ['Computer', 'Background service'],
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
  await expect(page.getByRole('button', { name: 'Start city…' })).toBeVisible()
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

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the overview is readable, ${theme} theme`, async ({ page, openDemo }) => {
    for (const gascity of ['busy', 'stuck', 'small']) {
      await openDemo({ theme, gascity })
      await openView(page, 'Gas City')
      await expect(page.getByText('Agent time')).toBeVisible()
      const { checked, failures } = await auditRegionContrast(page, '[role=tabpanel]')
      expect(checked).toBeGreaterThan(20)
      expect(failures, gascity).toEqual([])
      expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
    }
  })

  test(`the causes and the repeated mail are readable, ${theme} theme`, async ({ page, openDemo }) => {
    await openDemo({ theme })
    await openView(page, 'Gas City')
    await page.getByText('Likely causes and what to do').click()
    expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
    await openTab(page, 'Mail')
    await page.getByRole('button', { name: /BLOCKED: Cannot commit/ }).click()
    await page.getByText('The same message from before, twice').click()
    expect(await accessibilityProblems(page, '[role=tabpanel]')).toEqual([])
  })
}

test('reviews provider changes and monitor repairs on a phone without applying them', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openDemo()
  await openView(page, 'Gas City')
  await openTab(page, 'Health')
  const panel = page.getByRole('tabpanel')
  const press = (name: string) => panel.getByRole('button', { name, exact: true }).click()
  await press('Providers')
  await press('New custom provider…')
  await panel.getByLabel('Provider name').fill('local')
  await panel.getByLabel('Executable', { exact: true }).fill('/opt/reviewer')
  await panel.getByLabel('Environment (one NAME=value per line)').fill('MODE=review')
  await press('Review launch settings')
  await expect(panel.getByText(/Only save commands you trust/)).toBeVisible()
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await press('Cancel')
  await press('GitHub PR monitors')
  await expect(panel.getByText('Update berth availability')).toBeVisible()
  await press('Create repair beads for monitor…')
  await expect(panel.getByText(/including those outside the current search/)).toBeVisible()
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await press('Cancel')
  expect(await page.evaluate(() => window.__DEMO__!.calls.filter(call =>
    ['configure_city_provider', 'run_city_operation'].includes(call.command)))).toEqual([])
})

for (const width of [1280, 720, 390]) {
  test(`every tab of Gas City can be found at ${width} pixels`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width, height: 800 })
    await openDemo()
    await openView(page, 'Gas City')
    const list = page.getByRole('tablist', { name: 'Gas City' })
    const about = list.getByRole('tab', { name: 'What is Gas City?' })
    await expect(about).toBeInViewport({ ratio: 0.95 })

    const more = page.getByRole('button', { name: 'More tabs' })
    await more.click()
    const menu = page.getByRole('menu', { name: 'More tabs' })
    // What the row shows and what the menu lists are together all tabs, each once.
    const names = (await list.getByRole('tab').allTextContents()).map(name => name.trim())
    const cut = (await menu.getByRole('menuitem').allTextContents()).map(name => name.trim())
    expect(cut).toContain('All commands')
    expect(cut).not.toContain('What is Gas City?')
    for (const name of names) {
      const tab = list.getByRole('tab', { name, exact: true })
      if (!cut.includes(name)) await expect(tab, name).toBeInViewport({ ratio: 0.95 })
    }

    // By keyboard to a tab that is cut off: it opens and is in view, in front of the fixed one.
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    const chosen = list.getByRole('tab', { name: cut[cut.length - 1], exact: true })
    await expect(chosen).toHaveAttribute('aria-selected', 'true')
    await expect.poll(async () => {
      const [a, b] = [await chosen.boundingBox(), await about.boundingBox()]
      return a!.x + a!.width <= b!.x + 1
    }).toBe(true)

    // Now the first ones are cut off instead.
    await more.click()
    await expect(menu.getByRole('menuitem', { name: 'Overview' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(more).toBeFocused()
  })
}

test('Gas City has no More button while all tabs fit', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 2200, height: 900 })
  await openDemo()
  await openView(page, 'Gas City')
  await expect(page.getByRole('tab', { name: 'What is Gas City?' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'More tabs' })).toHaveCount(0)
})
