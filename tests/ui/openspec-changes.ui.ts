import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { expect, openTab, openView, still, test } from './demo'

const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name })

async function openTool(page: Page, name: string) {
  await page.getByRole('button', { name: 'OpenSpec tools' }).click()
  await dialog(page, 'OpenSpec tools').getByRole('combobox', { name: 'OpenSpec tool' }).selectOption({ label: name })
}

test('a refused archive names the reason and hands it to an agent', async ({ page, openDemo }) => {
  await openDemo({ leftovers: 'on' })
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: 'Review night-mode-board' }).click()
  await openTab(page, 'Overview')
  await page.getByRole('button', { name: /Archive early|Preview archive/ }).click()
  const archive = dialog(page, 'Archive “night-mode-board”')
  await expect(archive.getByText('The checks of this change found errors.')).toBeVisible()
  await expect(archive.getByRole('button', { name: 'Archive without the checks…' })).toBeVisible()
  await archive.getByRole('button', { name: 'Prompt for an agent…' }).click()
  const prompt = dialog(page, 'Prompt for night-mode-board')
  await expect(prompt.getByRole('radio', { name: /^Archive/ })).toBeChecked()
  await expect(prompt.getByTestId('change-prompt')).toContainText('Validation failed')
})

test('unfinished tasks lead to the tasks, and skipped actions are named', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
  await openTab(page, 'Overview')
  await expect(page.getByRole('heading', { name: 'Actions for agents' })).toBeVisible()
  await page.getByRole('button', { name: 'Archive early' }).click()
  const archive = dialog(page, 'Archive “add-berth-reservations”')
  await expect(archive.getByText('Run the tests (before a change is archived)')).toBeVisible()
  await archive.getByRole('button', { name: 'Open the tasks' }).click()
  await expect(archive).toBeHidden()
})

test('an action for agents is added with the keyboard', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'OpenSpec')
  await openTool(page, 'Lifecycle actions')
  const tools = dialog(page, 'OpenSpec tools')
  await tools.getByRole('button', { name: 'Add action…' }).focus()
  await page.keyboard.press('Enter')
  await tools.getByLabel('Title').fill('Update the guide')
  await tools.getByLabel('Instructions for the agent').fill('Change the pages that describe this feature.')
  await tools.getByRole('combobox', { name: 'Step' }).selectOption({ label: 'Before a change is archived' })
  await tools.getByRole('button', { name: 'Save action' }).focus()
  await page.keyboard.press('Enter')
  await tools.getByRole('button', { name: 'Move Update the guide up' }).click()
  await expect(tools.getByRole('listitem').first()).toContainText('Update the guide')
})

test('a new change shows its preset, and an idea becomes a prompt', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: 'New change' }).click()
  const create = dialog(page, 'New change')
  await expect(create.getByText('“harbor-quality” sets the workflow')).toBeVisible()
  await create.getByLabel('What should change, and why?').fill('Show tide times')
  await create.getByRole('button', { name: 'Let an agent write the documents…' }).click()
  const prompts = dialog(page, 'Agent prompts')
  await expect(prompts.getByTestId('change-prompt')).toContainText('Show tide times')
  for (const kind of [/^Other request/, /^Archive several/, /^Learn/]) {
    await prompts.getByRole('radio', { name: kind }).check({ force: true })
    await expect(prompts.getByTestId('change-prompt')).toContainText(/openspec/i)
  }
})

test('archived changes are deleted after a question', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'OpenSpec')
  await openTab(page, 'Clean up')
  const view = page.locator('[data-tour="openspec-clean-up"]')
  const heading = view.getByRole('heading', { name: /^Archived changes/ })
  const before = await heading.innerText()
  await view.getByRole('checkbox', { name: /^Select \d{4}-/ }).first().focus()
  await page.keyboard.press('Space')
  await view.getByRole('button', { name: 'Delete 1 change…' }).click()
  const question = dialog(page, 'Delete 1 change from the archive?')
  await expect(question.getByText('BeadSpec+ cannot undo this.')).toBeVisible()
  await question.getByRole('button', { name: 'Delete 1 change' }).click()
  await expect(question).toBeHidden()
  await expect(heading).not.toHaveText(before)
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`fits a phone and is readable in ${theme}`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openDemo({ theme, leftovers: 'on' })
    await openView(page, 'OpenSpec')
    const check = async () => {
      await still(page)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1)
      const open = page.getByRole('dialog')
      expect(await open.evaluate(element => [element, ...element.querySelectorAll('div, form')].filter(part => part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).overflowX !== 'visible').length)).toBe(0)
      expect((await auditRegionContrast(page, '[role=dialog]')).failures).toEqual([])
    }

    await openTool(page, 'Lifecycle actions')
    const tools = dialog(page, 'OpenSpec tools')
    await expect(tools.getByText('Tell the harbor office')).toBeVisible()
    await check()
    await tools.getByRole('button', { name: 'Edit Run the tests' }).click()
    await check()
    await tools.getByRole('combobox', { name: 'OpenSpec tool' }).selectOption({ label: 'Presets' })
    await expect(tools.getByText('../office-presets')).toBeVisible()
    await check()
    await tools.getByRole('combobox', { name: 'OpenSpec tool' }).selectOption({ label: 'Workflows and templates' })
    await tools.getByRole('button', { name: 'Import…' }).click()
    await expect(dialog(page, 'Import a workflow').getByRole('button', { name: 'Import workflow' })).toBeVisible()
    await check()
    await dialog(page, 'Import a workflow').getByRole('button', { name: 'Cancel' }).click()
    await tools.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'Check all' }).click()
    await dialog(page, 'Check all changes and specs').getByRole('radio', { name: /^Archived changes/ }).check({ force: true })
    await expect(page.getByRole('dialog').getByText(/archived changes/).first()).toBeVisible()
    await check()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'New change' }).click()
    await expect(dialog(page, 'New change').getByRole('combobox', { name: /^Preset/ })).toBeVisible()
    await check()
    await page.keyboard.press('Escape')

    await page.getByRole('button', { name: 'Agent prompts' }).click()
    await check()
    await page.keyboard.press('Escape')

    await openTab(page, 'Clean up')
    await page.getByRole('checkbox', { name: 'Select all archived changes' }).check()
    await expect(page.getByRole('button', { name: /^Delete \d+ changes?…/ })).toBeVisible()
    expect((await auditRegionContrast(page, '[data-tour="openspec-clean-up"]')).failures).toEqual([])
    await page.getByRole('button', { name: /^Delete \d+ changes?…/ }).click()
    await check()
  })
}
