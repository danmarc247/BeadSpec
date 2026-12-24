import type { Page } from '@playwright/test'
import { expect, openView, test, THEMES } from './demo'

const openImport = async (page: Page, change: string) => {
  await openView(page, 'OpenSpec')
  await page.locator('[data-testid="change-card"]').filter({ hasText: change }).getByRole('button', { name: /^Import/ }).click()
  const dialog = page.getByRole('dialog', { name: `Import “${change}” into Beads` })
  await expect(dialog).toBeVisible()
  return dialog
}

test.describe('Importing a change into Beads', () => {
  test('previews the import, works with the keyboard, and can be undone', async ({ page, openDemo }) => {
    await openDemo()
    const dialog = await openImport(page, 'rotate-webhook-keys')
    await expect(dialog.getByText('Creates 1 epic and 6 issues.')).toBeVisible()
    await expect(dialog.getByText('openspec:rotate-webhook-keys', { exact: true })).toBeVisible()

    // Leave one task out, then let the others follow each other.
    await dialog.getByRole('checkbox', { name: '2.2 Document the rotation' }).focus()
    await page.keyboard.press('Space')
    await expect(dialog.getByText('Creates 1 epic and 5 issues.')).toBeVisible()
    await dialog.getByRole('button', { name: 'One after another' }).focus()
    await page.keyboard.press('Enter')

    // Change what a single task waits for.
    await dialog.getByRole('button', { name: '1.3: Waits for 1.2' }).focus()
    await page.keyboard.press('Enter')
    // The focus starts at what is chosen.
    await page.keyboard.press('ArrowUp')
    const first = page.getByRole('dialog', { name: '1.3: Waits for 1.2' }).getByRole('checkbox', { name: '1.1 Store several keys per partner' })
    await expect(first).toBeFocused()
    await page.keyboard.press('Space')
    await page.keyboard.press('Escape')
    await expect(dialog.getByRole('button', { name: '1.3: Waits for 1.1, 1.2' })).toBeFocused()

    await dialog.getByRole('button', { name: 'Create 5 issues' }).focus()
    await page.keyboard.press('Enter')
    await expect(dialog.getByText('Created 1 epic and 5 issues.')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Done' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)

    // A second import finds the issues, and the one that was left out.
    const again = await openImport(page, 'rotate-webhook-keys')
    await expect(again.getByText(/^Creates 1 issue in the epic/)).toBeVisible()
    await again.getByText('Tasks with an issue (5)').click()
    await expect(again.getByText('1.1 Store several keys per partner', { exact: true }).first()).toBeVisible()
    await again.getByRole('button', { name: 'Cancel' }).click()

    await page.keyboard.press('ControlOrMeta+z')
    await expect(page.getByText('Undone: the import of rotate-webhook-keys.')).toBeVisible()
    await expect((await openImport(page, 'rotate-webhook-keys')).getByText('Creates 1 epic and 6 issues.')).toBeVisible()
  })

  test('keeps what exists, and renames an issue only when asked', async ({ page, openDemo }) => {
    await openDemo()
    const dialog = await openImport(page, 'add-berth-reservations')
    await expect(dialog.getByText('Creates 2 issues in the epic harbor-9k2. 6 issues stay as they are.')).toBeVisible()
    await expect(dialog.getByText('No longer in the tasks (1)')).toBeVisible()
    await expect(dialog.getByText('Email the skipper when a berth is reassigned')).toBeVisible()

    await dialog.getByRole('button', { name: 'Rename the issue' }).click()
    await dialog.getByRole('button', { name: 'Create 2 issues and rename 1' }).click()
    await expect(dialog.getByText('Renamed 1 issue: harbor-9k2.4.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Undo the import' }).click()
    await expect(page.getByText('Undone: the import of add-berth-reservations.')).toBeVisible()
  })

  for (const theme of THEMES) {
    test(`fits a narrow window in the ${theme} theme`, async ({ page, openDemo }) => {
      await page.setViewportSize({ width: 720, height: 700 })
      await openDemo({ theme })
      const dialog = await openImport(page, 'add-berth-reservations')
      await expect(dialog.getByRole('button', { name: 'Create 2 issues' })).toBeInViewport()
      const overflow = await dialog.evaluate(element => [element, ...element.querySelectorAll('[role=region]')].map(part => part.scrollWidth - part.clientWidth))
      expect(Math.max(...overflow)).toBeLessThanOrEqual(1)
    })
  }
})
