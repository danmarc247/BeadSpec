import { expect, openTab, openView, test, THEMES } from './demo'

test.describe('Cleaning up finished plans', () => {
  test('archives finished changes with the keyboard and offers to close the epic', async ({ page, openDemo }) => {
    await openDemo({ leftovers: 'on' })
    await openView(page, 'OpenSpec')
    await openTab(page, 'Clean up')
    const view = page.locator('[data-tour="openspec-clean-up"]')
    await expect(view.getByRole('heading', { name: 'Finished changes (3)', exact: true })).toBeVisible()
    await expect(view.getByText('Check failed')).toBeVisible()
    await expect(view.getByRole('checkbox', { name: 'Select night-mode-board' })).toBeDisabled()

    await view.getByRole('checkbox', { name: 'Select all changes' }).focus()
    await page.keyboard.press('Space')
    await view.getByRole('button', { name: 'Archive 2 changes…' }).focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Archive 2 changes' })
    await expect(dialog.getByText('Requirements in 1 spec: 1 changed.')).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await dialog.getByRole('button', { name: 'Archive 2 changes' }).focus()
    await page.keyboard.press('Enter')
    await expect(dialog.getByText('2 of 2 changes archived.')).toBeVisible()

    await dialog.getByRole('button', { name: 'Close harbor-lb4…' }).click()
    await page.getByRole('dialog', { name: 'Close harbor-lb4' }).getByRole('button', { name: 'Close 1 issue' }).click()
    await expect(view.getByRole('heading', { name: 'Finished changes (1)', exact: true })).toBeVisible()
  })

  test('lists forgotten issues, keeps one and closes another with undo', async ({ page, openDemo }) => {
    await openDemo({ leftovers: 'on' })
    await openView(page, 'OpenSpec')
    await openTab(page, 'Clean up')
    const view = page.locator('[data-tour="openspec-clean-up"]')
    await expect(view.getByText('Its change vessel-history-pages is archived.')).toBeVisible()
    await expect(view.getByText('Started, but not changed for 43 days.')).toBeVisible()

    await view.getByRole('checkbox', { name: 'Select harbor-ps2' }).check()
    await view.getByRole('button', { name: 'Still needed', exact: true }).click()
    await expect(view.getByText('Still needed (1)')).toBeVisible()

    await view.getByRole('checkbox', { name: 'Select harbor-qc6' }).check()
    await view.getByRole('button', { name: 'Close 1 issue…' }).click()
    await page.getByRole('dialog', { name: 'Close harbor-qc6' }).getByRole('button', { name: 'Close 1 issue' }).click()
    await expect(view.getByRole('button', { name: 'harbor-qc6' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(view.getByRole('button', { name: 'harbor-qc6' })).toBeVisible()
  })

  for (const theme of THEMES) {
    test(`fits a narrow window in the ${theme} theme`, async ({ page, openDemo }) => {
      await page.setViewportSize({ width: 720, height: 700 })
      await openDemo({ leftovers: 'on', theme })
      await openView(page, 'OpenSpec')
      await openTab(page, 'Clean up')
      await expect(page.getByText(/^Issues that look forgotten/)).toBeVisible()
      const overflow = await page.locator('[data-tour="openspec-clean-up"]').evaluate(element => element.scrollWidth - element.clientWidth)
      expect(overflow).toBeLessThanOrEqual(1)
    })
  }
})
