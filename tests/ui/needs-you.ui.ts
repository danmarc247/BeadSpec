import { createRequire } from 'node:module'
import type { Page } from '@playwright/test'
import type { AxeResults } from 'axe-core'
import { THEMES, expect, mainNav, openView, test } from './demo'

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')

/** WCAG A and AA problems inside one part of the page. */
async function accessibilityProblems(page: Page, selector: string) {
  await page.addScriptTag({ path: AXE })
  return page.evaluate(async root => {
    const { axe } = window as unknown as { axe: { run: (context: string, options: object) => Promise<AxeResults> } }
    const { violations } = await axe.run(root, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })
    return violations.map(({ id, nodes }) => `${id}: ${nodes.map(node => node.html.slice(0, 160)).join(' | ')}`)
  }, selector)
}

const VIEW = '[data-tour="needs-you"]'
const items = (page: Page) => page.locator('[data-need]')
const detail = (page: Page) => page.locator('article')
/** The words of the action group come from the data, so tests pick items by kind. */
const item = (page: Page, reason: RegExp) => items(page).filter({ hasText: reason }).first()

test('every kind of item opens, and the count matches the list', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Needs you')
  await expect(items(page).first()).toBeVisible()
  const kinds = [
    /Waits for your decision/, /replied to you/, /waits for your permission/, /^.*Message from/, /failed/, /no change for/,
    /Paused:/, /wait for each other/, /date has passed/, /parts are done/, /tasks of this plan are done/, /A commit mentions it/,
  ]
  const count = Number((await mainNav(page).getByRole('button', { name: /^Needs you/ }).getAttribute('aria-label'))!.match(/\d+/)![0])
  await expect(page.getByText(`1 of ${count}`, { exact: true })).toBeVisible()
  for (const kind of kinds) {
    const row = item(page, kind)
    await row.scrollIntoViewIfNeeded()
    await row.click()
    await expect(row).toHaveAttribute('aria-current', 'true')
    await expect(detail(page).getByRole('heading', { level: 2 })).toHaveText(await row.locator('.line-clamp-2').innerText())
  }
})

test('an answer opens the next item, and the issue can be opened again', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Needs you')
  const row = item(page, /Waits for your decision/)
  const title = await row.locator('.line-clamp-2').innerText()
  await row.click()
  const send = detail(page).getByRole('button', { name: 'Answer and close' })
  await expect(send).toBeDisabled()
  await detail(page).getByRole('radio').first().check()
  await send.click()
  await expect(items(page).filter({ hasText: title })).toHaveCount(0)
  await expect(detail(page).getByRole('heading', { level: 2 })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Reopen' }).click()
  await expect(items(page).filter({ hasText: title })).toHaveCount(1)
})

test('put off, then bring back', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Needs you')
  const row = item(page, /no change for/)
  const title = await row.locator('.line-clamp-2').innerText()
  await row.click()
  await detail(page).getByRole('button', { name: 'Put off until…' }).click()
  await page.getByRole('button', { name: /^In two weeks/ }).click()
  await expect(items(page).filter({ hasText: title })).toHaveCount(0)
  await page.getByRole('button', { name: /^Put off\s*\d/ }).click()
  await page.getByRole('button', { name: `Bring back now: ${title}` }).click()
  await expect(page.getByRole('button', { name: `Bring back now: ${title}` })).toHaveCount(0)
})

test('arrow keys walk through the list', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Needs you')
  await items(page).first().focus()
  for (let step = 0; step < 6; step++) await page.keyboard.press('ArrowDown')
  await expect(items(page).nth(6)).toBeFocused()
  await expect(items(page).nth(6)).toHaveAttribute('aria-current', 'true')
})

test('a narrow window opens the item as a sheet and returns to the list', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 520, height: 800 })
  await openDemo()
  await openView(page, 'Needs you')
  await expect(items(page).first()).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await items(page).first().click()
  const sheet = page.getByRole('dialog', { name: 'Needs you' })
  await expect(sheet.getByRole('heading', { level: 2 }).last()).toBeVisible()
  await sheet.getByRole('button', { name: 'Next item' }).click()
  expect(await accessibilityProblems(page, '[role=dialog]')).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(items(page).nth(1)).toBeFocused()
})

test('says when nothing waits', async ({ page, openDemo }) => {
  await openDemo({ needs: 'none' })
  await openView(page, 'Needs you')
  await expect(page.getByText('Nothing waits for you', { exact: true })).toBeVisible()
  await expect(mainNav(page).getByRole('button', { name: 'Needs you', exact: true })).toBeVisible()
})

test('a source that fails is named, and the others stay', async ({ page, openDemo }) => {
  await openDemo({ needs: 'failing' })
  await openView(page, 'Needs you')
  await expect(page.getByText('Questions and stuck issues could not be loaded.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again: Questions and stuck issues' })).toBeVisible()
  await expect(items(page).first()).toBeVisible()
  expect(await accessibilityProblems(page, VIEW)).toEqual([])
})

test('a large project draws only the rows in view', async ({ page, openDemo }) => {
  await openDemo({ issues: 2000 })
  await openView(page, 'Needs you')
  await page.getByRole('button', { name: /^Waiting for other work/ }).click()
  await expect(items(page).first()).toBeVisible()
  expect(await page.locator('[data-tour="needs-you-list"] [data-index]').count()).toBeLessThan(80)
})

for (const theme of THEMES) {
  test(`has no accessibility problems, ${theme} theme`, async ({ page, openDemo }) => {
    await openDemo({ theme })
    await openView(page, 'Needs you')
    for (const kind of [/Waits for your decision/, /waits for your permission/, /Message from/, /wait for each other/]) {
      const row = item(page, kind)
      await row.scrollIntoViewIfNeeded()
      await row.click()
      await expect(detail(page).getByText(/Reading the question/)).toHaveCount(0)
      expect(await accessibilityProblems(page, VIEW), String(kind)).toEqual([])
    }
    await page.getByRole('button', { name: /^Waiting for other work/ }).click()
    await page.getByRole('button', { name: /^Put off\s*\d/ }).click()
    expect(await accessibilityProblems(page, VIEW)).toEqual([])
    expect(await accessibilityProblems(page, 'nav[aria-label="Main views"]')).toEqual([])
  })
}
