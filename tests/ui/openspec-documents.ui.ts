import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { expect, openTab, openView, still, test } from './demo'

const PHONE = { width: 390, height: 844 }
const pastTheEdge = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function openChange(page: Page, name: string) {
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: `Review ${name}` }).click()
  await openTab(page, 'Overview')
}

async function openTool(page: Page, name: string) {
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: 'OpenSpec tools' }).click()
  await page.getByRole('combobox', { name: 'OpenSpec tool' }).selectOption(name)
  return page.getByRole('dialog', { name: 'OpenSpec tools' })
}

for (const [name, viewport] of Object.entries({ 'a computer': { width: 1280, height: 800 }, 'a phone': PHONE })) {
  test(`missing documents are written from their template on ${name}`, async ({ page, openDemo }) => {
    await page.setViewportSize(viewport)
    await openDemo()
    await openChange(page, 'offline-tablets')
    const dialog = page.getByRole('dialog')

    await page.getByRole('button', { name: 'Create Design from template' }).click()
    const text = dialog.getByRole('textbox')
    await expect(text).toHaveValue(/## Decisions/)
    await still(page)
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
    expect(await pastTheEdge(page)).toBe(0)
    await text.fill('## Decisions\n\nTablets keep the reservations of one week.\n')
    await dialog.getByRole('button', { name: 'Create file' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: 'Edit design.md' })).toBeVisible()

    await page.getByRole('button', { name: 'New delta spec' }).click()
    await dialog.getByRole('textbox', { name: 'Name of the new spec' }).fill('tablets/offline')
    await dialog.getByRole('button', { name: 'Continue' }).click()
    await dialog.getByRole('button', { name: 'Create file' }).click()
    await expect(page.getByRole('button', { name: 'specs/tablets/offline/spec.md', exact: true })).toBeVisible()
    expect(await pastTheEdge(page)).toBe(0)
  })

  test(`the details of a change are edited on ${name}`, async ({ page, openDemo }) => {
    await page.setViewportSize(viewport)
    await openDemo()
    await openChange(page, 'offline-tablets')
    await page.getByRole('button', { name: 'Edit details' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: 'Goal' }).fill('Work without a connection')
    await dialog.getByRole('button', { name: 'Add area to Affected areas' }).click()
    await dialog.getByRole('textbox', { name: 'Affected areas: area 1' }).fill('tablets')
    await still(page)
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
    expect(await pastTheEdge(page)).toBe(0)
    await dialog.getByRole('button', { name: 'Save details' }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole('button', { name: 'Edit details' }).click()
    await expect(dialog.getByRole('textbox', { name: 'Goal' })).toHaveValue('Work without a connection')
  })

  test(`a workflow and its templates are edited on ${name}`, async ({ page, openDemo }) => {
    await page.setViewportSize(viewport)
    await openDemo()
    const tools = await openTool(page, 'workflows')
    await tools.getByText('quick-fix', { exact: true }).click()
    await tools.getByRole('button', { name: 'Edit schema.yaml of quick-fix' }).click()
    const editor = page.getByRole('dialog', { name: 'Edit schema.yaml of quick-fix' })
    const text = editor.getByRole('textbox')
    const before = await text.inputValue()
    await text.fill(before.replace('template: tasks.md', 'template: steps.md'))
    await editor.getByRole('button', { name: 'Save' }).click()
    await expect(editor.getByRole('alert')).toContainText("Template file 'templates/steps.md' not found")
    await still(page)
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
    expect(await pastTheEdge(page)).toBe(0)
    await editor.getByRole('button', { name: 'Discard changes' }).click()
    await expect(text).toHaveValue(before)
    await editor.getByRole('button', { name: 'Close' }).click()
    await expect(tools.getByRole('button', { name: 'New workflow' })).toBeVisible()
  })

  test(`the project configuration is a form on ${name}`, async ({ page, openDemo }) => {
    await page.setViewportSize(viewport)
    await openDemo()
    const tools = await openTool(page, 'configuration')
    await tools.getByRole('combobox', { name: 'Workflow for new changes' }).selectOption('quick-fix')
    await tools.getByRole('button', { name: 'Add rules' }).click()
    await tools.getByRole('textbox', { name: /: rule 1$/ }).last().fill('Name the screen that changes')
    await still(page)
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
    expect(await pastTheEdge(page)).toBe(0)
    await tools.getByRole('button', { name: 'Check and save' }).click()
    await expect(tools.getByText('Saved.')).toBeVisible()
    await tools.getByRole('button', { name: 'Edit as text' }).click()
    await expect(page.getByRole('dialog', { name: 'Project configuration' }).getByRole('textbox')).toHaveValue(/schema: quick-fix[\s\S]*Name the screen/)
  })
}

for (const theme of ['oled', 'light', 'cream']) {
  test(`documents, workflows and settings are readable on a phone in the ${theme} theme`, async ({ page, openDemo }) => {
    await page.setViewportSize(PHONE)
    await openDemo({ theme })
    await openChange(page, 'offline-tablets')
    await page.getByRole('button', { name: 'Edit details' }).click()
    await expect(page.getByRole('textbox', { name: 'Goal' })).toBeVisible()
    await still(page)
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Changes', exact: true }).first().click()
    const tools = await openTool(page, 'workflows')
    await tools.getByText('quick-fix', { exact: true }).click()
    await still(page)
    expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
    expect(await tools.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  })
}

test('unsaved text of a document is there after a closed dialog', async ({ page, openDemo }) => {
  await openDemo()
  await openChange(page, 'offline-tablets')
  const edit = page.getByRole('button', { name: 'Edit proposal.md' })
  await edit.click()
  const text = page.getByRole('dialog').getByRole('textbox')
  await text.press('Control+End')
  await text.pressSequentially('One more reason.')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await edit.click()
  await expect(text).toHaveValue(/One more reason\.$/)
  await text.press('Control+Enter')
  await expect(page.getByRole('dialog')).toBeHidden()
})
