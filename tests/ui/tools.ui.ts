import { ISSUE, expect, issueRow, test } from './demo'

test('Settings → Tools & Updates shows all 4 tools, update badge, and read-only install preview', async ({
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
  await expect(dialog.getByTestId('tools-summary')).toContainText('3 of 4 installed')
  // Opening Settings compares nothing with the internet
  await expect(dialog.getByTestId('tool-row-bd')).not.toContainText('Up to date')
  await dialog.getByRole('button', { name: 'Check for updates' }).click()
  await expect(dialog.getByTestId('tools-summary')).toContainText('1 update available')

  // All 4 companion tools are listed with clear status badges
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
  await expect(page.getByTestId('tools-summary')).toContainText('4 of 4 installed')
})
