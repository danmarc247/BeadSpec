import { ISSUE, expect, issueRow, mainNav, test, workspaceTabs } from './demo'

test.beforeEach(async ({ page, openDemo }) => {
  await openDemo()
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
})

test('J, K and Enter open issues from the list', async ({ page }) => {
  await page.keyboard.press('j')
  await page.keyboard.press('j')
  await page.keyboard.press('Enter')
  await expect(workspaceTabs(page)).toHaveCount(1)

  await page.keyboard.press('k')
  await page.keyboard.press('Enter')
  await expect(workspaceTabs(page)).toHaveCount(2)
})

test('arrow keys preview issues', async ({ page }) => {
  await page.keyboard.press('ArrowDown')
  await expect(workspaceTabs(page)).toHaveCount(1)
  const first = await workspaceTabs(page).innerText()
  await page.keyboard.press('ArrowDown')
  await expect(workspaceTabs(page)).not.toHaveText(first)
  await expect(workspaceTabs(page)).toHaveCount(1)
})

test('the command palette runs a command and closes on Escape', async ({ page }) => {
  const palette = page.getByRole('dialog', { name: 'Command palette' })

  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette.getByRole('combobox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(palette).toBeHidden()

  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette.getByRole('combobox')).toBeFocused()
  await page.keyboard.type('Focus view')
  await page.keyboard.press('Enter')
  await expect(palette).toBeHidden()
  await expect(issueRow(page, 'Cache vessel lookups by MMSI')).toBeVisible()
  await expect(issueRow(page, ISSUE.title)).toHaveCount(0)
})

test('closing a dialog leaves the keyboard where it was', async ({ page }) => {
  const search = page.getByRole('searchbox').or(page.getByPlaceholder(/search/i)).first()
  for (const keys of ['ControlOrMeta+k', 'ControlOrMeta+,']) {
    await search.focus()
    await page.keyboard.press(keys)
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(search).toBeFocused()
  }
})

test('views can be reached and opened with Tab and Enter', async ({ page }) => {
  await mainNav(page).getByRole('button', { name: 'All', exact: true }).focus()
  await page.keyboard.press('Tab')
  await expect(mainNav(page).getByRole('button', { name: 'Focus', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(issueRow(page, ISSUE.title)).toHaveCount(0)
})

test('Escape closes settings', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('open tabs can be changed and closed with the keyboard', async ({ page }) => {
  await issueRow(page, ISSUE.title).dblclick()
  await issueRow(page, 'Berth reservations v2').dblclick()
  await expect(workspaceTabs(page)).toHaveCount(2)
  const first = workspaceTabs(page).first().getByRole('button', { name: ISSUE.title })
  await first.focus()
  await page.keyboard.press('Enter')
  await expect(first).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press('Tab')
  await expect(workspaceTabs(page).first().getByRole('button', { name: 'Close tab' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(workspaceTabs(page)).toHaveCount(1)
  await expect(workspaceTabs(page)).toHaveText(/Berth reservations v2/)
})

test('the arrow keys change the width of the issue list', async ({ page }) => {
  const divider = page.getByRole('separator', { name: 'Width of the issue list' })
  const width = async () => Math.round((await page.getByLabel('Issues', { exact: true }).boundingBox())!.width)
  const before = await width()
  await divider.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect.poll(width).toBeGreaterThan(before + 50)
})
