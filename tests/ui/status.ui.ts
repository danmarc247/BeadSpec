import { ISSUE, expect, issueRow, test } from './demo'

const OTHER = 'Login redirect loops when the session cookie is expired'

test('every offered status can be chosen for an issue, including back to open', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, OTHER).click()
  // List rows have the status in a longer name, so only the button of the open issue matches.
  const current = (status: string) => page.getByRole('button', { name: status, exact: true })
  let from = 'in progress'
  for (const to of ['open', 'blocked', 'open', 'closed', 'open', 'in progress']) {
    await current(from).click()
    await page.getByRole('dialog').getByRole('button', { name: to, exact: true }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(current(to)).toBeVisible()
    from = to
  }
})

test('selected issues can be set to open together', async ({ page, openDemo }) => {
  await openDemo()
  for (const title of [ISSUE.title, OTHER]) await expect(issueRow(page, title)).toHaveAccessibleName(/in progress/i)
  await issueRow(page, ISSUE.title).click()
  await issueRow(page, OTHER).click({ modifiers: ['Shift'] })
  await page.getByRole('toolbar').getByRole('button', { name: 'Set status' }).click()
  await page.getByRole('menuitemradio', { name: 'Open', exact: true }).click()
  await page.getByRole('button', { name: /^Change \d+ issues$/ }).click()
  await expect(page.getByText(/status is now Open/)).toBeVisible()
  for (const title of [ISSUE.title, OTHER]) await expect(issueRow(page, title)).not.toHaveAccessibleName(/in progress/i)
})
