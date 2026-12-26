import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, test } from './demo'

test('Settings → Tools & Updates shows the tools by group, update badge, and read-only install preview', async ({
  page,
  openDemo,
}) => {
  await openDemo({ gitnexus: 'off' })
  await expect(issueRow(page, ISSUE.title)).toBeVisible()

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Tools & Updates' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  await expect(dialog.getByRole('heading', { name: 'Tools & Updates' })).toBeVisible()
  await expect(dialog.getByTestId('tools-env-badge')).toContainText('Demo (read-only)')
  await expect(dialog.getByTestId('tools-summary')).toContainText('13 installed')
  // Opening Settings compares nothing with the internet
  await expect(dialog.getByTestId('tool-row-bd')).not.toContainText('Up to date')
  await dialog.getByRole('button', { name: 'Check for updates' }).click()
  await expect(dialog.getByTestId('tools-summary')).toContainText('5 updates available')

  // The four core tools are always listed, the others when they are installed
  await expect(dialog.getByTestId('tool-row-bd')).toContainText('Beads')
  await expect(dialog.getByTestId('tool-row-bd')).toContainText('Up to date')

  await expect(dialog.getByTestId('tool-row-openspec')).toContainText('OpenSpec')
  await expect(dialog.getByTestId('tool-row-openspec')).toContainText('Update available')
  await expect(dialog.getByTestId('tool-row-openspec')).toContainText('v2.4.1')
  await expect(dialog.getByTestId('tool-row-openspec')).toContainText('v2.4.2')

  await expect(dialog.getByTestId('tool-row-gc')).toContainText('Gas City')
  await expect(dialog.getByTestId('tool-row-gc')).toContainText('Up to date')

  await expect(dialog.getByTestId('tool-row-gitnexus')).toContainText('GitNexus')
  await expect(dialog.getByTestId('tool-row-gitnexus')).toContainText('Not installed')

  // Clicking Install opens the inline confirmation preview showing the exact command
  await dialog.getByRole('button', { name: 'Install GitNexus' }).click()
  const confirm = dialog.getByTestId('tool-confirm-gitnexus')
  await expect(confirm).toBeVisible()
  await expect(dialog.getByTestId('tool-command-preview-gitnexus')).toHaveText(
    'npm install -g gitnexus@latest',
  )
  await expect(dialog.getByTestId('tools-demo-readonly-notice')).toBeVisible()
  await expect(confirm.getByRole('button', { name: 'Run this command' })).toBeDisabled()

  // Cancel closes the confirmation preview
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(confirm).toBeHidden()
})

test('a failed tool run says so and shows the output', async ({ page, openDemo }) => {
  await openDemo({ tools: 'failing' })
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Tools & Updates' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Check for updates' }).click()
  await dialog.getByRole('button', { name: 'Update OpenSpec' }).click()
  await dialog.getByRole('button', { name: 'Run this command' }).click()

  const result = dialog.getByTestId('tool-result-openspec')
  await expect(result).toContainText('Failed')
  await expect(result).toContainText('exit code 243')
  await expect(result).toContainText('EACCES')
})

test('the tool list and the top bar agree about GitNexus', async ({ page, openDemo }) => {
  await openDemo()
  await expect(page.getByRole('button', { name: /^GitNexus/ })).toBeVisible()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Tools & Updates' }).click()
  await expect(page.getByTestId('tool-row-gitnexus')).toContainText('v1.6.12')
  await expect(page.getByTestId('tools-summary')).toContainText('14 installed')
  await expect(page.getByRole('dialog').getByText(/^Not installed: /)).toHaveText('Not installed: Dolt, OpenCode')
  // Agent environments shows the same copy.
  await expect(page.getByTestId('tool-row-orca')).toContainText('v1.4.321')
})

const openTools = async (page: Page) => {
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Tools & Updates/ }).click()
  return page.getByRole('dialog')
}

test('Update all runs the selected updates and shows each result', async ({ page, openDemo }) => {
  await openDemo({ tools: 'working' })
  const dialog = await openTools(page)
  const check = dialog.getByRole('button', { name: 'Check for updates' })
  await check.click()
  const updateAll = dialog.getByRole('button', { name: 'Update all…' })
  // Both buttons are in one line, at the right edge of the list.
  const [left, right, list] = await Promise.all([updateAll, check, dialog.getByTestId('tool-row-bd')].map(part => part.boundingBox()))
  expect(left!.y).toBe(right!.y)
  expect(Math.abs(right!.x + right!.width - list!.x - list!.width)).toBeLessThan(4)
  await updateAll.click()

  const entry = (id: string) => dialog.getByTestId(`update-all-${id}`)
  await expect(entry('claude_code')).toContainText('Claude Code is running')
  await expect(entry('claude_code').getByRole('checkbox')).not.toBeChecked()
  await expect(entry('t3code').getByRole('checkbox')).toBeDisabled()
  await expect(entry('t3code')).toContainText('t3 update')
  await entry('gh').getByRole('checkbox').uncheck()

  await dialog.getByRole('button', { name: 'Run 2 updates' }).click()
  await expect(dialog.getByTestId('update-all')).toContainText('1 updated, 1 failed')
  await expect(entry('openspec')).toContainText('exit code 243')
  await expect(entry('codex')).toContainText('Codex 0.180.0 is installed now.')
  await expect(entry('gh')).toContainText('Not selected')
  // It could not be selected.
  await expect(entry('t3code')).toContainText('By hand')
  await expect(dialog.getByTestId('tool-row-codex')).toContainText('Up to date')
})

test('the results of Update all stay when the connection is lost', async ({ page, openDemo }) => {
  await openDemo({ tools: 'lost' })
  const dialog = await openTools(page)
  await dialog.getByRole('button', { name: 'Check for updates' }).click()
  await dialog.getByRole('button', { name: 'Update all…' }).click()
  await dialog.getByRole('button', { name: 'Run 3 updates' }).click()
  const results = dialog.getByTestId('update-all')
  await expect(results).toContainText('1 updated, 2 failed')
  const problem = dialog.getByRole('alert').filter({ hasText: 'Could not look for the tools again' })
  await expect(problem).toBeVisible()
  await problem.getByRole('button', { name: 'Try again' }).press('Enter')
  await expect(problem).toHaveCount(0)
  await expect(results).toContainText('OpenSpec 2.4.2 is installed now.')
  await expect(dialog.getByTestId('tool-row-openspec')).toContainText('Up to date')
})

test('the automatic check is off at first, then counts and lists new versions without a pop-up', async ({ page, openDemo }) => {
  await openDemo()
  const dialog = await openTools(page)
  const auto = dialog.getByRole('switch', { name: 'Check for new versions automatically' })
  await expect(auto).not.toBeChecked()
  await auto.click()
  // Five tools and BeadSpec+.
  await expect(dialog.getByRole('button', { name: 'Tools & Updates , 6 updates' })).toBeVisible({ timeout: 15_000 })
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-toast]')).toHaveCount(0)

  await page.getByRole('button', { name: 'Notifications, off while Live is off, 1 new' }).click()
  await page.getByRole('dialog', { name: 'Notifications' }).getByRole('button', { name: /6 new versions are available/ }).click()
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Tools & Updates' })).toBeVisible()
})

test('Set up all shows every command first, then runs them in order', async ({ page, openDemo }) => {
  await openDemo({ tools: 'setup' })
  const dialog = await openTools(page)
  await dialog.getByRole('button', { name: 'Set up all…' }).click()

  const panel = dialog.getByTestId('setup-all')
  await expect(panel).toBeVisible()
  // Every required command is previewed in dependency order before anything runs.
  const steps = panel.locator('ol > li')
  await expect(steps).toHaveCount(4)
  await expect(steps.nth(0)).toContainText('Node.js')
  await expect(steps.nth(0)).toContainText('Needed for: GitNexus')
  await expect(steps.nth(1)).toContainText('Beads')
  await expect(steps.nth(2)).toContainText('OpenSpec')
  await expect(steps.nth(3)).toContainText('GitNexus')
  await expect(steps.nth(3)).toContainText('After: Node.js')
  await expect(panel.getByTestId('setup-command-node')).toContainText('nodejs.org')
  await expect(panel.getByTestId('setup-command-gitnexus')).toContainText('npm install -g gitnexus@latest')

  await panel.getByRole('button', { name: 'Run 4 commands' }).click()
  await expect(panel).toContainText('4 done', { timeout: 15_000 })
  await expect(dialog.getByTestId('tool-row-node')).toContainText('v24.12.0')
  await expect(dialog.getByTestId('tool-row-bd')).toContainText('v1.4.2')
  await expect(dialog.getByTestId('tool-row-openspec')).toContainText('v2.4.2')
  await expect(dialog.getByTestId('tool-row-gitnexus')).toContainText('v1.6.12')
})

test('the top bar shows a quiet yellow indicator for slightly outdated tools without a pop-up', async ({ page, openDemo }) => {
  await openDemo()
  const dialog = await openTools(page)
  await dialog.getByRole('button', { name: 'Check for updates' }).click()
  await expect(dialog.getByTestId('tools-summary')).toContainText('5 updates available')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  await expect(page.locator('[data-toast]')).toHaveCount(0)
  const indicator = page.getByTestId('outdated-tools-indicator')
  await expect(indicator).toBeVisible()
  await expect(indicator).toHaveAttribute('data-severity', 'slightly')
  await expect(indicator).toContainText('OpenSpec update')
  await indicator.click()
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Tools & Updates' })).toBeVisible()
})

test('a far-behind tool shows a non-intrusive notification and amber indicator', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'outdated' })
  const outdatedDialog = await openTools(page)
  await outdatedDialog.getByRole('switch', { name: 'Check for new versions automatically' }).click()
  await page.keyboard.press('Escape')
  await expect(outdatedDialog).toBeHidden()

  const toast = page.locator('[data-toast]')
  await expect(toast).toContainText('GitNexus 1.6.2 is too old for BeadSpec+', { timeout: 15_000 })
  const farIndicator = page.getByTestId('outdated-tools-indicator')
  await expect(farIndicator).toBeVisible()
  await expect(farIndicator).toHaveAttribute('data-severity', 'far_behind')
  await expect(farIndicator).toContainText('GitNexus outdated')
  await toast.getByRole('button', { name: 'Tools & Updates' }).click()
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Tools & Updates' })).toBeVisible()
})

const findNewVersion = async (page: Page) => {
  const dialog = await openTools(page)
  await dialog.getByRole('button', { name: 'Check for updates' }).click()
  const card = dialog.getByTestId('app-release')
  await expect(card).toContainText('0.6.1 is available')
  return card
}

test('a new version of BeadSpec+ is downloaded and installed only after two clicks', async ({ page, openDemo }) => {
  await openDemo()
  const card = await findNewVersion(page)
  await card.getByRole('button', { name: 'What is new' }).click()
  await expect(card.getByRole('listitem').first()).toContainText('several tools one after another')
  await expect(card.getByRole('progressbar')).toHaveCount(0)

  // By keyboard, and cancelled once.
  await card.getByRole('button', { name: 'Download 0.6.1' }).press('Enter')
  await expect(card.getByRole('progressbar', { name: 'Downloading BeadSpec+' })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Enter')
  await card.getByRole('button', { name: 'Download 0.6.1' }).click()
  await expect(card).toContainText('its signature is correct', { timeout: 15_000 })
  await card.getByRole('button', { name: 'Install and restart' }).click()
  await expect(card.getByRole('alert')).toContainText('Nothing is installed')
})

test('a new version of BeadSpec+ waits for a text that is not saved', async ({ page, openDemo }) => {
  await openDemo()
  await page.evaluate(() => localStorage.setItem('beadspec-quick-capture', JSON.stringify({ state: { title: 'Buy rope' }, version: 0 })))
  const card = await findNewVersion(page)
  await card.getByRole('button', { name: 'Download 0.6.1' }).click()
  const install = card.getByRole('button', { name: 'Install and restart' })
  await expect(card.getByRole('list', { name: 'Unsaved texts' })).toContainText('Buy rope', { timeout: 15_000 })
  await expect(install).toBeDisabled()
  await page.evaluate(() => localStorage.removeItem('beadspec-quick-capture'))
  await expect(install).toBeEnabled()
})

test('a wrong signature is named, and the download page is offered', async ({ page, openDemo }) => {
  await openDemo({ update: 'wrong-signature' })
  const card = await findNewVersion(page)
  await card.getByRole('button', { name: 'Download 0.6.1' }).click()
  await expect(card.getByRole('alert')).toContainText('The signature does not match', { timeout: 15_000 })
  await expect(card.getByRole('button', { name: 'Open the download page' })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Install and restart' })).toHaveCount(0)
})

test('a copy that BeadSpec+ cannot replace gets a command or the download page', async ({ page, openDemo }) => {
  await openDemo({ update: 'command' })
  await expect(await findNewVersion(page)).toContainText('brew upgrade --cask beadspec')
  await openDemo({ update: 'page' })
  const card = await findNewVersion(page)
  await expect(card).toContainText('BeadSpec_0.6.1_aarch64.dmg')
  await expect(card.getByRole('button', { name: 'Open the download page' })).toBeVisible()
})
