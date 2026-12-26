import { ISSUE, expect, issueRow, openView, test } from './demo'

test('a narrow issue row shows whole labels only, and nothing over the priority', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 1280, height: 832 })
  await openDemo()
  const row = issueRow(page, ISSUE.title)
  await expect(row.getByText('$1.99')).toBeVisible()
  const cut = await row.evaluate(element => {
    const line = element.querySelector('[data-row-facts]')!
    const box = line.getBoundingClientRect()
    return [...line.children].filter(child => {
      const { top, right } = child.getBoundingClientRect()
      return top < box.bottom && right > Math.min(box.right, element.lastElementChild!.getBoundingClientRect().left)
    }).map(child => child.textContent)
  })
  expect(cut).toEqual([])
})

test('the number of items leaves the icon of Needs you free on a phone', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openDemo()
  await openView(page, 'Progress')
  const entry = page.getByRole('navigation', { name: 'Mobile views' }).getByRole('button', { name: /^Needs you, \d\d items/ })
  const icon = (await entry.locator('svg').boundingBox())!
  const number = (await entry.getByText(/^\d\d$/).boundingBox())!
  expect(number.x - icon.x).toBeGreaterThanOrEqual(icon.width * 0.7)
})

test('the navigation of a phone stays in view under the bar of the Web View', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openDemo()
  const nav = page.getByRole('navigation', { name: 'Mobile views' })
  await expect(nav).toBeVisible()
  // The demo has no such bar. It is the first thing in the frame of the app.
  await page.locator('[data-app-frame]').evaluate(frame => {
    const bar = document.createElement('div')
    bar.style.cssText = 'flex-shrink:0;height:67px'
    frame.prepend(bar)
  })
  const { y, height } = (await nav.boundingBox())!
  expect(y + height).toBe(844)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(844)
})
