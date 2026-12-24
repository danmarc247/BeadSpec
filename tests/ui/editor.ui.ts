import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { ISSUE, expect, issueRow, openTab, openView, test } from './demo'

const chooser = (page: Page) => page.getByRole('dialog', { name: 'Which editor do you use?' })
const calls = (page: Page) => page.evaluate(() => window.__DEMO__!.calls.filter(call => call.command === 'open_in_editor').map(call => call.args))
const openRequirement = (page: Page) => page.getByRole('article', { name: 'Reject overlapping reservations' }).getByRole('button', { name: 'Open in editor' })

async function openChange(page: Page) {
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
}

async function openCommit(page: Page) {
  await issueRow(page, ISSUE.title).click()
  await openTab(page, 'Code changes')
  await page.getByRole('region', { name: 'Commits' }).getByRole('button', { name: 'Reject overlapping reservations', exact: true }).click()
}

test('the first use asks for the editor, and the next one does not', async ({ page, openDemo }) => {
  await openDemo()
  await openChange(page)
  await openRequirement(page).click()
  await expect(chooser(page).getByRole('button', { name: 'Open file' })).toBeDisabled()
  expect(await calls(page)).toEqual([])
  await chooser(page).getByRole('radio', { name: /^VS Code/ }).check({ force: true })
  await page.keyboard.press('Enter')
  await expect(chooser(page)).toBeHidden()
  await expect.poll(() => calls(page)).toMatchObject([{
    editor: { kind: 'found', id: 'vscode' },
    file: { root: 'project', path: 'openspec/changes/add-berth-reservations/specs/berth-reservations/spec.md', line: expect.any(Number) },
  }])
  await openRequirement(page).click()
  await expect.poll(async () => (await calls(page)).length).toBe(2)
  await expect(chooser(page)).toBeHidden()
})

test('a changed file opens at its first new line', async ({ page, openDemo }) => {
  await openDemo({ editor: 'chosen' })
  await openCommit(page)
  await page.getByRole('button', { name: 'Open src/api/reservations.ts in editor' }).click()
  await expect.poll(() => calls(page)).toMatchObject([{
    editor: { kind: 'found', id: 'zed' },
    file: { root: 'repository', path: 'src/api/reservations.ts', line: expect.any(Number) },
  }])
})

test('a file that cannot be opened offers its path', async ({ page, openDemo, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openDemo({ editor: 'remote' })
  await openCommit(page)
  await page.getByRole('button', { name: 'Open src/api/reservations.ts in editor' }).click()
  await expect(page.getByText('BeadSpec+ knows no way to open it there with Zed')).toBeVisible()
  await page.getByRole('button', { name: 'Copy path' }).click()
  await expect(page.getByText('Copied the path')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('/srv/harbor/src/api/reservations.ts')
})

test('Settings take another program and keep it', async ({ page, openDemo }) => {
  await openDemo({ editor: 'none' })
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.locator('[data-tour="settings"]')
  await settings.getByRole('button', { name: 'Editor', exact: true }).click()
  await expect(settings.getByText('BeadSpec+ found no editor that it knows')).toBeVisible()
  await settings.getByRole('radio', { name: 'Another program' }).check({ force: true })
  await settings.getByLabel('Program', { exact: true }).fill('/opt/my editor')
  await settings.getByLabel('Arguments').fill('+{line}')
  await expect(settings.getByRole('alert')).toHaveText('The place {file} is missing')
  await settings.getByLabel('Arguments').fill('+{line} {file}')
  await expect(settings.getByRole('alert')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await openChange(page)
  await openRequirement(page).click()
  await expect.poll(() => calls(page)).toMatchObject([{ editor: { kind: 'own', program: '/opt/my editor', arguments: '+{line} {file}' } }])
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the choice is readable in ${theme} and fits 720 px`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 800 })
    await openDemo({ theme })
    await openChange(page)
    await openRequirement(page).click()
    await chooser(page).getByRole('radio', { name: 'Another program' }).check({ force: true })
    expect(await chooser(page).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    await expect(chooser(page).getByRole('button', { name: 'Open file' })).toBeInViewport({ ratio: 1 })
    expect((await auditRegionContrast(page, '[data-tour="editor-chooser"]')).failures).toEqual([])
  })
}
