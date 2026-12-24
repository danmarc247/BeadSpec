import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { expect, openView, still, test, THEMES } from './demo'

const SIZES = { 'a computer': { width: 1280, height: 800 }, 'a phone': { width: 390, height: 844 } }
const pastTheEdge = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const wider = (page: Page) => page.getByRole('dialog').evaluate(dialog => [...dialog.querySelectorAll('*')].filter(part => part.getBoundingClientRect().right > dialog.getBoundingClientRect().right + 1 && getComputedStyle(part).position !== 'absolute').map(part => part.outerHTML.slice(0, 120)))

async function openTools(page: Page, tool: string) {
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: 'OpenSpec tools' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('combobox', { name: 'OpenSpec tool' }).selectOption({ label: tool })
  return dialog
}

for (const [name, viewport] of Object.entries(SIZES)) {
  test.describe(`OpenSpec on ${name}`, () => {
    test.use({ viewport })

    test('shows for which agents it is set up, and names old files before a setup', async ({ page, openDemo }) => {
      await openDemo()
      const dialog = await openTools(page, 'Setup and coding agents')
      await expect(dialog.getByRole('list', { name: 'In this project' })).toContainText('Claude Code')
      await expect(dialog.getByRole('list', { name: 'For all your projects' })).toContainText('Version')
      await dialog.getByRole('combobox', { name: 'Coding agents' }).selectOption({ label: 'Cursor' })
      await expect(dialog).toContainText('.claude/commands/openspec/apply.md')
      await still(page)
      expect(await wider(page)).toEqual([])
      expect(await accessibilityProblems(page)).toEqual([])
      await dialog.getByRole('button', { name: 'Set up…' }).click()
      const question = page.getByRole('dialog', { name: 'Set up OpenSpec in a project' })
      await expect(question).toContainText('--tools=cursor')
      await expect(question).toContainText('.claude/commands/openspec/apply.md')
      await expect(question.getByRole('button', { name: 'Run command' })).toBeVisible()
      await question.getByRole('button', { name: 'Cancel' }).click()
      expect(await pastTheEdge(page)).toBe(0)
    })

    test('shows and changes the global settings', async ({ page, openDemo }) => {
      await openDemo()
      const dialog = await openTools(page, 'Global settings')
      await expect(dialog.getByRole('checkbox', { name: /^propose/ })).toBeChecked()
      await expect(dialog.getByRole('checkbox', { name: /^verify/ })).not.toBeChecked()
      await still(page)
      expect(await wider(page)).toEqual([])
      expect(await accessibilityProblems(page)).toEqual([])
      await dialog.getByRole('checkbox', { name: /^verify/ }).check()
      await dialog.getByRole('button', { name: 'Save the selection…' }).click()
      const question = page.getByRole('dialog', { name: 'Change a global setting' })
      await expect(question).toContainText('Step 1 of 2')
      await expect(question).toContainText('openspec config set workflows')
      await question.getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog).toBeVisible()
      expect(await pastTheEdge(page)).toBe(0)
    })
  })
}

test('sets up a new project from its page', async ({ page, openDemo }) => {
  await openDemo({ has: 'no-openspec' })
  await openView(page, 'OpenSpec')
  const article = page.getByRole('article', { name: /^OpenSpec/ })
  await article.getByRole('combobox', { name: 'Coding agents' }).selectOption({ label: 'Claude Code' })
  await article.locator('label', { hasText: 'All projects' }).click()
  await expect(article.getByRole('radio', { name: /^All projects/ })).toBeChecked()
  await expect(article).toContainText('~/.agents/skills')
  await article.getByRole('button', { name: 'Set up…' }).click()
  await expect(page.getByRole('dialog')).toContainText('--scope=global')
})

test('offers a way to install without Node.js', async ({ page, openDemo }) => {
  await openDemo({ has: 'no-openspec', openspec: 'off' })
  await openView(page, 'OpenSpec')
  const article = page.getByRole('article', { name: /^OpenSpec/ })
  await expect(article).toContainText('Install OpenSpec in step 1 first.')
  await article.getByRole('button', { name: 'Install OpenSpec' }).click()
  await article.getByRole('combobox', { name: 'Install with' }).selectOption({ label: 'Its own installer' })
  await expect(article.getByTestId('tool-command-preview-openspec')).toContainText('openspec.dev/cli/install.sh')
})

for (const theme of [...THEMES, 'oled', 'cream'] as const) {
  test(`is readable in the theme ${theme}`, async ({ page, openDemo }) => {
    await openDemo({ theme })
    const dialog = await openTools(page, 'Global settings')
    await expect(dialog.getByText('Usage statistics')).toBeVisible()
    await still(page)
    expect(await accessibilityProblems(page)).toEqual([])
  })
}
