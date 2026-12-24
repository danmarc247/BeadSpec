import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { auditRegionContrast } from './contrast'
import { expect, openTab, openView, test, type DemoQuery } from './demo'

const BOT = 'xoxb-made-up-0123456789'
const APP = 'xapp-made-up-0123456789'
const SETUP = '[data-tour="chat-setup"]'
const wizard = (page: Page) => page.locator(SETUP)
const title = (page: Page, name: string) => expect(wizard(page).getByRole('heading', { level: 1, name })).toBeVisible()
const ran = (page: Page) => page.evaluate(() => window.__DEMO__!.calls.filter(call => call.command === 'run_chat_action').length)

async function openChat(page: Page, openDemo: (query?: DemoQuery) => Promise<void>, query: DemoQuery) {
  await openDemo(query)
  await openView(page, 'Gas City')
  await openTab(page, 'Chat')
}

/** Presses the main button of a page with the keyboard. */
const proceed = (page: Page, name = 'Continue') => wizard(page).getByRole('button', { name, exact: true }).press('Enter')

async function toTokens(page: Page) {
  await page.getByRole('button', { name: 'Set up chat' }).press('Enter')
  await title(page, 'What is chat good for?')
  await proceed(page)
  await title(page, 'Slack or Discord?')
  await proceed(page)
  await title(page, 'Who can write to the agents?')
  await wizard(page).getByRole('checkbox').press('Space')
  await proceed(page)
  await title(page, 'Create the Slack app')
  await proceed(page)
  await title(page, 'Enter the tokens')
}

async function enterTokens(page: Page) {
  await wizard(page).getByLabel('Bot token').fill(BOT)
  await wizard(page).getByLabel('App-level token').fill(APP)
  await wizard(page).getByLabel('Workspace ID').fill('T0HARBOR1')
}

test('chat is found in the settings, and is hidden with Gas City', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Gas City')
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Chat' })).toHaveCount(0)
  await openTab(page, 'What is Gas City?')
  await page.getByRole('button', { name: 'Open the setting' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const chat = settings.getByRole('switch', { name: 'Chat from Slack and Discord' })
  await chat.press('Space')
  await expect(chat).toBeChecked()

  const gasCity = settings.getByRole('switch', { name: 'Gas City', exact: true })
  await gasCity.press('Space')
  await expect(chat).not.toBeChecked()
  await gasCity.press('Space')
  await expect(chat).toBeChecked()
  await settings.getByRole('button', { name: 'Close settings' }).click()
  await openView(page, 'Gas City')
  await openTab(page, 'Chat')
  await expect(page.getByRole('button', { name: 'Set up chat' })).toBeVisible()
})

test('Slack is set up with the keyboard, up to the first message', async ({ page, openDemo }) => {
  await openChat(page, openDemo, { chat: 'new' })
  await toTokens(page)
  await enterTokens(page)
  await proceed(page, 'Save and continue')

  await title(page, 'Connect the city with Slack')
  await expect(wizard(page).getByTestId('chat-command')).toContainText('import add')
  expect(await ran(page)).toBe(0)
  await proceed(page, 'Run the commands')
  await expect(wizard(page).getByRole('status').filter({ hasText: 'Slack is set up.' })).toBeVisible()
  await proceed(page)

  await title(page, 'Give channels their own agent')
  await wizard(page).getByLabel('Channel ID').fill('C0HARBOR01')
  await wizard(page).getByLabel('Agent').selectOption('harbor/reviewer')
  await proceed(page, 'Connect the channel')
  const confirm = page.getByRole('dialog', { name: 'Connect the channel' })
  await expect(confirm.getByTestId('chat-command')).toContainText('bind-room C0HARBOR01 harbor/reviewer')
  await confirm.getByRole('button', { name: 'Connect', exact: true }).press('Enter')
  await confirm.getByRole('button', { name: 'Close', exact: true }).last().press('Enter')
  await expect(wizard(page).getByRole('list', { name: 'Connected channels' })).toContainText('C0HARBOR01')
  await proceed(page)

  await title(page, 'Try it')
  await expect(wizard(page).getByRole('list', { name: 'Connection' })).toContainText('A message in C0HARBOR01 reached mayor', { timeout: 20_000 })
  await proceed(page, 'Finish')
  await expect(wizard(page)).toHaveCount(0)
  await expect(page.locator('[data-tour="chat-slack"]')).toContainText('Connected')
})

test('the setup goes on where it was closed, and no token is kept', async ({ page, openDemo }) => {
  await openChat(page, openDemo, { chat: 'new' })
  await toTokens(page)
  await enterTokens(page)
  await page.keyboard.press('Escape')
  await expect(wizard(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Set up chat' }).click()
  await title(page, 'Enter the tokens')
  await expect(wizard(page).getByLabel('Bot token')).toHaveValue('')
  await enterTokens(page)
  await proceed(page, 'Save and continue')
  await title(page, 'Connect the city with Slack')
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, document.documentElement.outerHTML]))
  expect(kept).not.toMatch(/xox[a-z]-made|xapp-made/)
})

test('Discord is only added after the command was shown', async ({ page, openDemo }) => {
  await openChat(page, openDemo, { chat: 'new' })
  await page.getByRole('button', { name: 'Set up chat' }).click()
  await proceed(page)
  await wizard(page).getByRole('radio', { name: /Discord/ }).press('Space')
  await proceed(page)
  await wizard(page).getByRole('checkbox').press('Space')
  await proceed(page)
  await title(page, 'Add Discord to the city')
  await expect(wizard(page)).toContainText('without a licence')
  await expect(wizard(page).getByTestId('chat-command')).toContainText('gc import add https://github.com/gastownhall/gascity-packs/tree/main/discord')
  expect(await ran(page)).toBe(0)
  await proceed(page, 'Run the commands')
  await expect(wizard(page).getByText('The city has the Discord pack.')).toBeVisible()
  expect(await ran(page)).toBe(1)
})

test('a failure names its cause and leads to the repair', async ({ page, openDemo }) => {
  await openChat(page, openDemo, { chat: 'failed' })
  await expect(page.getByRole('alert')).toContainText('Slack refused the app-level token')
  await page.getByRole('button', { name: 'Change the values' }).first().press('Enter')
  await title(page, 'Enter the tokens')
  await wizard(page).getByLabel('App-level token').fill(APP)
  await proceed(page, 'Save and continue')
  await title(page, 'Connect the city with Slack')
  await expect(wizard(page).getByTestId('chat-command')).toContainText('gc supervisor install')
})

test('the help of the setup opens next to it', async ({ page, openDemo }) => {
  await openChat(page, openDemo, { chat: 'new' })
  await page.getByRole('button', { name: 'Set up chat' }).click()
  await title(page, 'What is chat good for?')
  await proceed(page, 'Help')
  await expect(page.getByRole('heading', { name: 'Chat with agents in Slack or Discord' })).toBeVisible()
  await page.keyboard.press('Escape')
  await title(page, 'What is chat good for?')
})

for (const theme of ['dark', 'oled', 'light', 'cream']) {
  test(`every state and step is readable in ${theme}`, async ({ page, openDemo }) => {
    test.setTimeout(120_000)
    const check = async (selector: string) => {
      // A page fades in, and its colours are measured afterwards.
      await page.waitForTimeout(300)
      const { checked, failures } = await auditRegionContrast(page, selector)
      expect(checked).toBeGreaterThan(5)
      expect(failures, selector).toEqual([])
    }
    for (const chat of ['unfinished', 'running', 'failed', 'blocked', 'discord', 'new']) {
      await openChat(page, openDemo, { theme, chat })
      await expect(page.locator('[data-tour="gas-city-chat"] h3').first()).toBeVisible()
      await check('[data-tour="gas-city-chat"]')
      if (theme === 'dark') expect(await accessibilityProblems(page, '[data-tour="gas-city-chat"]'), chat).toEqual([])
    }
    await page.getByRole('button', { name: 'Set up chat' }).click()
    for (const step of ['What is chat good for?', 'Slack or Discord?', 'Who can write to the agents?', 'Create the Slack app', 'Enter the tokens', 'Connect the city with Slack', 'Give channels their own agent', 'Try it']) {
      await title(page, step)
      await check(SETUP)
      if (theme === 'dark') expect(await accessibilityProblems(page, SETUP), step).toEqual([])
      if (step.startsWith('Who')) await wizard(page).getByRole('checkbox').press('Space')
      if (step === 'Enter the tokens') await enterTokens(page)
      if (step.startsWith('Connect')) {
        await proceed(page, 'Run the commands')
        await expect(wizard(page).getByText('Slack is set up.')).toBeVisible()
        await check(SETUP)
      }
      if (step !== 'Try it') await proceed(page, step === 'Enter the tokens' ? 'Save and continue' : 'Continue')
    }
  })
}

for (const width of [720, 520]) {
  test(`fits a window ${width} pixels wide`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width, height: 700 })
    const fits = async (selector: string) => {
      const tooWide = await page.locator(selector).evaluate(root => [root, ...root.querySelectorAll('*')]
        // Code and commands may scroll inside their box, and Radix hides text for screen readers.
        .filter(element => element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX === 'visible' && element.clientWidth > 1)
        .filter(element => getComputedStyle(element).display !== 'inline')
        .map(element => element.outerHTML.slice(0, 160)))
      expect(tooWide).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
    await openChat(page, openDemo, { chat: 'running' })
    await expect(page.locator('[data-tour="chat-slack"]')).toBeVisible()
    await page.getByText('Connect a channel').click()
    await fits('[data-tour="gas-city-chat"]')
    await openChat(page, openDemo, { chat: 'new' })
    await toTokens(page)
    await fits(SETUP)
    await enterTokens(page)
    await proceed(page, 'Save and continue')
    await expect(wizard(page).getByTestId('chat-command')).toBeVisible()
    await fits(SETUP)
    await wizard(page).getByRole('button', { name: 'Back' }).click()
    await wizard(page).getByRole('button', { name: 'Back' }).click()
    await title(page, 'Create the Slack app')
    await fits(SETUP)
  })
}
