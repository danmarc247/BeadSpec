import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, test } from './demo'

const chip = (page: Page) => page.locator('span', { has: page.getByRole('button', { name: 'Remove area:api' }) }).last()
const remove = (page: Page) => page.getByRole('button', { name: 'Remove area:api' })

test('a label has the same width at rest, on hover and on keyboard focus', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await page.mouse.move(0, 0)
  await expect(remove(page)).toHaveCSS('opacity', '0')
  const rest = (await chip(page).boundingBox())!.width

  await chip(page).hover()
  await expect(remove(page)).toHaveCSS('opacity', '1')
  expect((await chip(page).boundingBox())!.width).toBe(rest)

  await page.mouse.move(0, 0)
  await page.keyboard.press('Shift')
  await remove(page).focus()
  await expect(remove(page)).toHaveCSS('opacity', '1')
  expect((await chip(page).boundingBox())!.width).toBe(rest)

  // As much room before the text as after it.
  const [box, text] = [(await chip(page).boundingBox())!, (await chip(page).getByText('area:api').boundingBox())!]
  expect(text.x - box.x).toBeCloseTo(box.x + box.width - text.x - text.width, 0)

  await page.keyboard.press('Enter')
  await expect(remove(page)).toHaveCount(0)
})

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1280, height: 800 } })

  test('labels are removed after choosing to edit them', async ({ page, openDemo }) => {
    await openDemo()
    await issueRow(page, ISSUE.title).tap()
    await expect(page.getByText('area:api', { exact: true }).last()).toBeVisible()
    await expect(remove(page)).toBeHidden()
    await page.getByRole('button', { name: 'Edit labels' }).tap()
    await remove(page).tap()
    await expect(remove(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Done' }).tap()
  })
})
