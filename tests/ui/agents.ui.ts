import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, test } from './demo'

const openAgents = async (page: Page) => {
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Set up: Coding agents' }).click()
}

test('Settings → Coding agents shows each agent and the exact change', async ({ page, openDemo }) => {
  await openDemo()
  await openAgents(page)
  const dialog = page.getByRole('dialog', { name: 'Coding agents' })
  await expect(dialog.getByRole('heading', { name: 'Coding agents' })).toBeFocused()
  await expect(dialog.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 3 }) })).toHaveCount(5)

  // Everything works with the keyboard alone.
  await dialog.getByRole('button', { name: 'Install for Claude Code' }).press('Enter')
  const plan = dialog.getByRole('region', { name: 'Set up Claude Code?' })
  await expect(plan).toContainText('claude mcp add-json --scope user beadspec -')
  await expect(plan).toContainText('"command": "/usr/bin/beadspec-mcp"')
  // The long text of the skill opens on demand.
  await expect(plan.getByText('name: beadspec-issues-and-changes')).toBeHidden()
  await plan.getByText(/^Show the change \(\d{2,} lines\)/).click()
  await expect(plan.getByText('name: beadspec-issues-and-changes')).toBeVisible()
  await expect(plan.getByRole('button', { name: 'Install', exact: true })).toBeDisabled()
  await plan.getByRole('button', { name: 'Cancel' }).click()
  await expect(plan).toBeHidden()

  await dialog.getByRole('button', { name: 'Back to all settings' }).click()
  await expect(page.getByRole('dialog', { name: 'Settings' }).getByRole('heading', { name: 'Tools & Updates' })).toBeVisible()
})

test('the command palette leads to the coding agents, which fit a narrow window', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 640, height: 700 })
  await openDemo({ agents: 'no-server' })
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('coding agents')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Coding agents' })
  await expect(dialog.getByTestId('agents-server-problem')).toBeVisible()
  expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)
})
