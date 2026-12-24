import { accessibilityProblems } from './accessibility'
import { ISSUE, THEMES, expect, issueRow, openTab, openView, test } from './demo'

test.describe('A project on a shared Beads server', () => {
  test('is read and changed like any other, and Health does not call it broken', async ({ page, openDemo }) => {
    await openDemo({ scenario: 'shared-server' })
    await issueRow(page, ISSUE.title).click()
    await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()
    await openTab(page, 'Activity')
    await expect(page.getByText('This project uses a shared Beads server')).toBeVisible()

    await openView(page, 'Health')
    const checks = page.locator('[data-tour=health-checks]')
    await expect(checks.locator('[aria-busy=true]')).toHaveCount(0)
    await expect(checks.getByText('The issues are on a shared Beads server.')).toBeVisible()
    await expect(checks.getByRole('button', { name: 'Turn on live updates' })).toHaveCount(0)
    await expect(checks.getByText('not supported by the http backend', { exact: false }).filter({ visible: true })).toHaveCount(0)

    await openView(page, 'Needs you')
    await expect(page.locator('main [aria-busy=true]')).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  for (const theme of THEMES) {
    test(`says where the token goes when the server refuses it, ${theme} theme`, async ({ page, openDemo }) => {
      await page.setViewportSize({ width: 720, height: 800 })
      await openDemo({ scenario: 'shared-server-refused', theme })
      const failed = page.locator('[data-tour=connection-failed]')
      await expect(failed.getByRole('alert')).toContainText('did not accept the token')
      await expect(failed.getByText('[beads.harbor.example:8443]')).toBeVisible()
      await expect(failed.getByText('password = YOUR_TOKEN')).toBeVisible()
      await expect(failed.getByRole('button', { name: 'Try again' })).toBeVisible()
      expect(await accessibilityProblems(page, '[data-tour=connection-failed]')).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(720)
    })
  }
})
