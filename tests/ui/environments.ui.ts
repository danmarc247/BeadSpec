import { auditRegionContrast } from './contrast'
import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, test, typeText } from './demo'
import { ENVIRONMENTS } from '../../src/lib/agentEnvironments/facts'
import { TOPICS } from '../../src/lib/agentEnvironments/types'

const openGuides = async (page: Page) => {
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('button', { name: 'Agent environments', exact: true }).press('Enter')
  await expect(settings.getByRole('region', { name: 'Agent environments' })).toBeVisible()
  return settings
}

test('each guide answers every question, with the keyboard alone', async ({ page, openDemo }) => {
  await openDemo()
  const dialog = await openGuides(page)
  for (const { id, name } of ENVIRONMENTS) {
    await dialog.getByRole('button', { name: `Guide for ${name}` }).press('Enter')
    const guide = dialog.getByTestId(`environment-${id}`)
    await expect(guide.getByRole('heading', { name, exact: true })).toBeVisible()
    for (const topic of TOPICS) {
      await expect(guide.getByTestId(`support-${topic.id}`)).toContainText(/Works|Works with limits|Does not work|Not checked/)
    }
  }
  await dialog.getByRole('button', { name: 'Set up coding agents' }).click()
  await expect(page.getByRole('region', { name: 'Coding agents' })).toBeVisible()
})

test('an issue gets "Open in" only after an environment is switched on', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open in' })).toHaveCount(0)

  const dialog = await openGuides(page)
  await dialog.getByRole('button', { name: 'Guide for T3 Code' }).click()
  await dialog.getByRole('switch', { name: 'Use T3 Code with BeadSpec+' }).press('Space')
  await expect(dialog.getByText('T3 Code 0.1.17').first()).toBeVisible()
  await dialog.getByRole('button', { name: 'Close settings' }).click()

  await page.getByRole('button', { name: 'Open in' }).press('Enter')
  const preview = page.getByTestId('prompt-preview')
  await expect(preview).toContainText(ISSUE.id)
  await expect(preview).not.toContainText('Two clerks')
  await page.getByRole('button', { name: 'Open a draft in T3 Code' }).click()
  await expect(page.getByText('This is the demo. Nothing is opened.')).toBeVisible()
})

test('Orca offers a worktree for an issue, and the project on its page', async ({ page, openDemo }) => {
  await openDemo()
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await typeText(page, 'orca')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await dialog.getByRole('button', { name: 'Guide for Orca' }).click()
  await dialog.getByRole('switch', { name: 'Use Orca with BeadSpec+' }).press('Space')
  await expect(dialog.getByText('Orca 1.4.321').first()).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Open this project in Orca' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close settings' }).click()

  await issueRow(page, ISSUE.title).click()
  await page.getByRole('button', { name: 'Open in' }).press('Enter')
  await page.getByRole('button', { name: 'Create a worktree in Orca' }).press('Enter')
  await expect(page.getByText('This is the demo. Nothing is opened.')).toBeVisible()
})

test('only the page scrolls, never the settings window around it', async ({ page, openDemo }) => {
  await openDemo({ environments: 'on' })
  const dialog = await openGuides(page)
  await dialog.getByRole('heading', { name: 'Add-ons by other people' }).evaluate(heading => heading.scrollIntoView())
  expect(await dialog.evaluate(element => [element, ...element.querySelectorAll('*')]
    .filter(part => part.scrollTop > 0).map(part => part.getAttribute('data-settings-section')))).toEqual(['Agent environments'])
  await expect(dialog.getByRole('button', { name: 'Close settings' })).toBeInViewport()
})

test('the command palette finds an environment by its name', async ({ page, openDemo }) => {
  await openDemo()
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await typeText(page, 'paseo')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: 'Agent environments' })).toBeVisible()
})

for (const width of [520, 1280]) {
  test(`the guides fit a window of ${width} pixels`, async ({ page, openDemo }) => {
    await openDemo()
    const dialog = await openGuides(page)
    await page.setViewportSize({ width, height: 700 })
    for (const { name } of ENVIRONMENTS) {
      await dialog.getByRole('button', { name: `Guide for ${name}` }).click()
      expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth), name).toBeLessThanOrEqual(0)
    }
  })
}

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the guides and "Open in" are readable, ${theme}`, async ({ page, openDemo }) => {
    const audit = async (what: string, atLeast: number) => {
      const { checked, failures } = await auditRegionContrast(page, '[role=dialog]')
      expect(checked, what).toBeGreaterThan(atLeast)
      expect(failures, `${what} (${theme}):\n${JSON.stringify(failures, null, 2)}`).toEqual([])
    }
    await openDemo({ theme, environments: 'on' })
    await issueRow(page, ISSUE.title).click()
    await page.getByRole('button', { name: 'Open in' }).click()
    await expect(page.getByTestId('prompt-preview')).toBeVisible()
    // The button of T3 Code is dimmed until the name of the repository is known.
    await expect(() => audit('Open in', 5)).toPass({ timeout: 5_000 })
    await page.keyboard.press('Escape')

    const dialog = await openGuides(page)
    for (const { name } of ENVIRONMENTS) {
      await dialog.getByRole('button', { name: `Guide for ${name}` }).click()
      await expect(dialog.getByRole('button', { name: 'Look again' })).toBeVisible()
      await audit(name, 40)
    }
  })
}
