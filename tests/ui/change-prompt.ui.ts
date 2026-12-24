import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { expect, openView, test, typeText } from './demo'

const dialog = (page: Page, change: string) => page.getByRole('dialog', { name: `Prompt for ${change}` })
const prompt = (page: Page) => page.getByTestId('change-prompt')
const kind = (page: Page, name: RegExp) => page.getByRole('radio', { name })

async function openChange(page: Page, change: string) {
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: `Review ${change}` }).click()
}

test('the prompt is shown, fits the stage and is copied as shown', async ({ page, openDemo, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openDemo()
  await openChange(page, 'add-berth-reservations')
  await page.getByRole('button', { name: 'Copy prompt' }).click()
  await expect(dialog(page, 'add-berth-reservations')).toContainText('BeadSpec+ does not start an agent.')
  await expect(kind(page, /^Build/)).toBeChecked()
  await expect(prompt(page)).toContainText('Build the OpenSpec change `add-berth-reservations`.')
  await expect(prompt(page)).toContainText('> - harbor-9k2')
  await expect(page.getByText(/requirements are not accepted yet/)).toBeVisible()
  await kind(page, /^Explore/).check({ force: true })
  await expect(prompt(page)).toContainText('Do not change any files')

  await dialog(page, 'add-berth-reservations').getByRole('button', { name: 'Copy prompt' }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  // The clipboard of Windows has its own line ends.
  expect(copied.replace(/\r\n/g, '\n')).toBe(await prompt(page).textContent())
  expect(copied).not.toMatch(/\/(home|Users|projects)\//)
  await expect(page.getByText('Copied the prompt')).toBeVisible()
  await expect(page.getByRole('button', { name: /T3 Code/ })).toHaveCount(0)
})

test('the command palette offers it only while a change is open', async ({ page, openDemo }) => {
  await openDemo()
  await expect(page.locator('[data-issue-row]').first()).toBeVisible()
  const option = page.getByRole('option', { name: /Copy a prompt for this change/ })
  await page.keyboard.press('ControlOrMeta+k')
  await typeText(page, 'prompt')
  await expect(page.getByRole('combobox')).toHaveValue('prompt')
  await expect(option).toHaveCount(0)
  await page.keyboard.press('Escape')
  await openChange(page, 'add-berth-reservations')
  await page.keyboard.press('ControlOrMeta+k')
  await typeText(page, 'prompt')
  await expect(option).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(prompt(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page, 'add-berth-reservations')).toBeHidden()
})

test('T3 Code gets a draft, and nothing is sent', async ({ page, openDemo }) => {
  await openDemo({ environments: 'on' })
  await openChange(page, 'add-berth-reservations')
  await page.getByRole('button', { name: 'Copy prompt' }).click()
  await page.getByRole('button', { name: 'Open as draft in T3 Code' }).click()
  await expect.poll(() => page.evaluate(() => window.__DEMO__!.calls.filter(call => call.command === 'open_in_agent_app').map(call => call.args)))
    .toMatchObject([{ agentApp: 't3code', request: { kind: 'draft' } }])
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`is readable in ${theme} and fits 720 px`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 800 })
    await openDemo({ theme })
    await openChange(page, 'add-berth-reservations')
    await page.getByRole('button', { name: 'Copy prompt' }).click()
    await expect(prompt(page)).toBeVisible()
    const box = dialog(page, 'add-berth-reservations')
    expect(await box.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await expect(box.getByRole('button', { name: 'Copy prompt' })).toBeInViewport({ ratio: 1 })
    expect((await auditRegionContrast(page, '[data-tour="openspec-prompt"]')).failures).toEqual([])
  })
}
