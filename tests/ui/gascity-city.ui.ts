import type { Page } from '@playwright/test'
import { accessibilityProblems } from './accessibility'
import { expect, openTab, openView, still, test } from './demo'

const pastTheEdge = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const VIEWPORTS = Object.entries({ 'a computer': { width: 1280, height: 800 }, 'a phone': { width: 390, height: 844 } })

for (const [name, viewport] of VIEWPORTS) {
  test(`reloads the settings of a city after a question on ${name}`, async ({ page, openDemo }) => {
    await page.setViewportSize(viewport)
    await openDemo()
    await openView(page, 'Gas City')
    await page.getByRole('button', { name: 'Pause, stop or reload port-city' }).click()
    await page.getByRole('menuitem', { name: 'Reload settings…' }).press('Enter')
    const question = page.getByRole('dialog', { name: 'Reload the city settings' })
    await expect(question).toContainText('Changes something')
    await expect(question).toContainText('gc reload --soft')
    await still(page)
    expect(await accessibilityProblems(page)).toEqual([])
    expect(await pastTheEdge(page)).toBe(0)
    await question.getByRole('button', { name: 'Cancel' }).click()
    await expect(question).toBeHidden()
  })
}

const THEMES = ['dark', 'oled', 'light', 'cream'] as const
/** Nothing is wider than its place and nothing is hard to read or to reach. */
async function isSound(page: Page, name: string, part = '[role=tabpanel]:not([hidden])') {
  await still(page)
  expect(await accessibilityProblems(page, part), name).toEqual([])
  expect(await pastTheEdge(page), `${name} is wider than the window`).toBe(0)
  expect(await page.locator(part).evaluate(element => element.scrollWidth - element.clientWidth), `${name} is wider than its place`).toBe(0)
}

for (const [name, viewport] of VIEWPORTS) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport })

    test('controls the background service and says that it is shared', async ({ page, openDemo }) => {
      await openDemo()
      await openView(page, 'Gas City')
      await openTab(page, 'Computer')
      const panel = page.getByRole('tabpanel')
      await expect(panel).toContainText('Background service')
      await expect(panel.getByRole('button', { name: 'Stop…' })).toBeVisible()
      await isSound(page, 'the tab Computer')
      await panel.getByRole('button', { name: 'Uninstall…' }).click()
      const question = page.getByRole('dialog')
      await expect(question).toContainText('All cities stop')
      await expect(question).toContainText('gc supervisor uninstall')
      await isSound(page, 'the question', '[role=dialog]')
      await page.keyboard.press('Escape')
      await expect(question).toBeHidden()
      await expect(page.getByRole('button', { name: 'Sign out… (https://gascity.com)' })).toBeVisible()
      await expect(panel).toContainText('Nothing is reported.')
    })

    test('creates a city with a form', async ({ page, openDemo }) => {
      await openDemo({ gascity: 'none' })
      await openView(page, 'Gas City')
      await page.getByRole('button', { name: 'Create a city…' }).click()
      const form = page.getByRole('dialog', { name: 'Create a city' })
      await isSound(page, 'the form', '[role=dialog]')
      await form.getByLabel('Folder', { exact: true }).fill('/home/dev/new-city')
      await form.getByLabel('Start with').selectOption('minimal')
      await form.getByLabel('Coding tool').selectOption('codex')
      await form.getByLabel('Folder', { exact: true }).press('Enter')
      const review = page.getByRole('dialog')
      await expect(review).toContainText('gc init')
      for (const part of ['--template=minimal', '--default-provider=codex', '--preserve-existing', 'can cost money', 'every city on the computer']) await expect(review).toContainText(part)
      await isSound(page, 'the review', '[role=dialog]')
    })

    test('checks a city that is off and shows its trace', async ({ page, openDemo }) => {
      await openDemo({ gascity: 'off' })
      await openView(page, 'Gas City')
      await openTab(page, 'Health')
      await page.getByRole('button', { name: 'Run all checks' }).click()
      await expect(page.getByRole('list', { name: 'Problems' }).getByRole('listitem').first()).toContainText('rig:tidepool:git')
      await isSound(page, 'the doctor')
      await page.getByRole('button', { name: 'Repair… (rig:tidepool:git)' }).click()
      await expect(page.getByRole('dialog')).toContainText('--check=rig:tidepool:git')
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Trace', exact: true }).click()
      const trace = page.getByRole('list', { name: 'Trace', exact: true })
      await expect(trace.getByRole('listitem')).toHaveCount(2)
      await page.getByLabel('Reason').selectOption('idle')
      await expect(trace.getByRole('listitem')).toHaveCount(1)
      await isSound(page, 'the trace')
      await page.getByRole('button', { name: 'Start tracing…' }).click()
      await expect(page.getByRole('dialog')).toContainText('--for=15m')
    })
  })
}

for (const theme of THEMES) {
  test(`the shared parts, the doctor and the trace are readable in ${theme}`, async ({ page, openDemo }) => {
    await openDemo({ theme })
    await openView(page, 'Gas City')
    await openTab(page, 'Computer')
    await expect(page.getByRole('heading', { name: 'Background service' })).toBeVisible()
    await isSound(page, 'the tab Computer')
    await openTab(page, 'Health')
    await page.getByRole('button', { name: 'Doctor', exact: true }).click()
    await page.getByRole('button', { name: 'Run all checks' }).click()
    await expect(page.getByRole('list', { name: 'Problems' })).toBeVisible()
    await isSound(page, 'the doctor')
    await page.getByRole('button', { name: 'Trace', exact: true }).click()
    await expect(page.getByRole('list', { name: 'Trace', exact: true })).toBeVisible()
    await isSound(page, 'the trace')
  })
}
