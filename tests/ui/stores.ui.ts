import type { Page } from '@playwright/test'
import { expect, openTab, openView, test } from './demo'

const PHONE = { width: 390, height: 844 }

async function openStores(page: Page) {
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: 'OpenSpec tools' }).click()
  const dialog = page.getByRole('dialog', { name: 'OpenSpec tools' })
  await dialog.getByRole('combobox', { name: 'OpenSpec tool' }).selectOption('external')
  await expect(dialog.getByRole('heading', { name: 'Stores', exact: true })).toBeVisible()
  return dialog
}

test.describe('OpenSpec stores and worksets', () => {
  test('works in another store with the keyboard and names it where something is written', async ({ page, openDemo }) => {
    await openDemo()
    const dialog = await openStores(page)
    await dialog.getByRole('listitem').filter({ hasText: 'team-standards' }).getByRole('button', { name: 'Work in this store' }).focus()
    await page.keyboard.press('Enter')
    await expect(dialog.getByText('In use here')).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()

    await expect(page.getByText('You are working in the store team-standards')).toBeVisible()
    await page.getByRole('button', { name: 'New change' }).click()
    await expect(page.getByRole('dialog', { name: 'New change' }).getByText('In the store team-standards')).toBeVisible()
    await page.keyboard.press('Escape')
    await openTab(page, 'Specs')
    await page.getByRole('button', { name: 'Leave this store' }).click()
    await expect(page.getByText('You are working in the store')).toHaveCount(0)
  })

  test('asks for the name before a store is deleted with its folder', async ({ page, openDemo }) => {
    await openDemo()
    const dialog = await openStores(page)
    await dialog.getByRole('listitem').filter({ hasText: 'harbor-plans' }).first().getByRole('button', { name: 'Delete with folder…' }).click()
    const question = page.getByRole('dialog', { name: 'Delete a store and its folder' })
    const run = question.getByRole('button', { name: 'Run command' })
    await expect(run).toBeDisabled()
    await question.getByLabel('Type “harbor-plans” to confirm').fill('harbor-plans')
    await run.click()
    await expect(question.getByRole('button', { name: 'Close' }).last()).toBeVisible()
  })

  test('says why a program cannot open a workset and remembers the choice', async ({ page, openDemo }) => {
    await openDemo()
    const dialog = await openStores(page)
    const programs = dialog.getByRole('combobox', { name: 'Program for harbor-all' })
    await expect(programs.getByRole('option', { name: 'Cursor (not available)' })).toBeDisabled()
    await programs.selectOption('zed')
    await dialog.getByText('Programs that can open a workset').click()
    await expect(dialog.getByText('The command cursor is not on the PATH.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Open…', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Open a workset in an editor' }).getByText('Opens the folders in Zed.')).toBeVisible()
  })

  for (const theme of ['dark', 'oled', 'light', 'cream']) {
    test(`fits a phone in the ${theme} theme`, async ({ page, openDemo }) => {
      await page.setViewportSize(PHONE)
      await openDemo({ theme })
      const dialog = await openStores(page)
      await dialog.getByText('Programs that can open a workset').click()
      expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
      await dialog.getByRole('listitem').filter({ hasText: 'team-standards' }).getByRole('button', { name: 'Work in this store' }).click()
      await dialog.getByRole('button', { name: 'Close', exact: true }).click()
      await expect(page.getByText('You are working in the store team-standards')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
    })
  }
})
