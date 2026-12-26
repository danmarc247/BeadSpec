import { expect, test, THEMES } from './demo'

for (const theme of THEMES) {
  test(`Environments list, health checks, and Web Companion panel work in ${theme} theme`, async ({ page, openDemo }) => {
    await page.addInitScript(selected => {
      localStorage.setItem('beadspec:theme', selected)
    }, theme)
    await openDemo({ advanced: 'off' })

    await page.getByRole('button', { name: 'Settings' }).click()
    const settings = page.locator('[data-tour="settings"]')
    await expect(settings).toBeVisible()

    await settings.getByRole('button', { name: /Show advanced/ }).click()
  await settings.getByRole('button', { name: 'Environments & Web View' }).click()
    await expect(settings.getByRole('heading', { name: 'Environments & Web View' })).toBeVisible()

    // Unified environments are listed: Local, Remote SSH, Demo.
    await expect(settings.locator('[data-environment-id="local"]')).toBeVisible()
    await expect(settings.locator('[data-environment-id="ssh:build-box"]')).toBeVisible()
    await expect(settings.locator('[data-environment-id="demo"]')).toBeVisible()

    // Health check updates the status line.
    await settings.locator('[data-environment-id="ssh:build-box"]').getByRole('button', { name: 'Check health' }).click()
    await expect(settings.locator('[data-environment-id="ssh:build-box"]')).toContainText('Reachable (Linux / x86_64)')

    // Adding a saved SSH host appends it to Remote SSH.
    await settings.getByLabel('Saved SSH hosts').fill('gpu-box:2222')
    await settings.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(settings.locator('[data-environment-id="ssh:gpu-box:2222"]')).toBeVisible()

    // Web Companion starts OFF by default.
    const toggle = settings.getByRole('switch', { name: 'Web View companion server' })
    await expect(toggle).toHaveAttribute('aria-checked', 'false')

    // Toggling ON starts the loopback companion server and shows commands without token in URL.
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await expect(settings).toContainText('http://127.0.0.1:43173')
    await expect(settings).toContainText('tailscale serve --bg http://127.0.0.1:43173')
    await expect(settings).toContainText('ssh -N -L 43173:127.0.0.1:43173 <host>')
    await expect(settings).toContainText('beadspec --server --port 43173')
    await expect(settings).toContainText('Observed projects (1)')
    await expect(settings).not.toContainText('?token=')

    // Toggling OFF stops it cleanly.
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-checked', 'false')
  })
}

test('Environments & Web View settings layout fits at 720px width', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 720, height: 800 })
  await openDemo({ advanced: 'off' })

  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.locator('[data-tour="settings"]')
  await settings.getByRole('button', { name: /Show advanced/ }).click()
  await settings.getByRole('button', { name: 'Environments & Web View' }).click()
  await expect(settings.locator('[data-environment-id="local"]')).toBeVisible()

  const toggle = settings.getByRole('switch', { name: 'Web View companion server' })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'true')

  const overflow = await settings.evaluate(el => el.scrollWidth > el.clientWidth + 2)
  expect(overflow).toBe(false)
})
