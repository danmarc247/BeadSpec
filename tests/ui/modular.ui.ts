import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, mainNav, openTab, openView, test, workspaceTabs } from './demo'

const commandsAsked = (page: Page) => page.evaluate(() => window.__DEMO__!.calls.map(call => call.command))

test.describe('Parts of the app and roles', () => {
  test('toggling OpenSpec, Gas City, and Git views off hides them cleanly while remaining views work', async ({
    page,
    openDemo,
  }) => {
    await openDemo()
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Gas City', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Code flows', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /^GitNexus/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Rig of port-city/ })).toBeVisible()

    // Open Settings and toggle OpenSpec, Gas City, and Git & PR / Code views OFF
    await page.getByRole('button', { name: 'Settings' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Your view' })).toBeVisible()

    // The issue tracker is off until someone wants one
    await dialog.getByRole('button', { name: 'Task source' }).click()
    await expect(dialog.getByRole('switch', { name: 'Issue tracker', exact: true })).toHaveAttribute('aria-checked', 'false')
    await dialog.getByRole('button', { name: 'Your view' }).click()

    await dialog.getByRole('switch', { name: 'OpenSpec', exact: true }).click()
    await dialog.getByRole('switch', { name: 'Gas City', exact: true }).click()
    await dialog.getByRole('switch', { name: 'Git & PR / Code views', exact: true }).click()
    await dialog.getByRole('button', { name: 'Close settings' }).click()

    // Disabled module nav items and top-bar indicators are hidden
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'Gas City', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'Code flows', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^GitNexus/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Rig of port-city/ })).toHaveCount(0)

    // Remaining enabled views stay 100% functional
    await openView(page, 'All')
    await expect(issueRow(page, ISSUE.title)).toBeVisible()
    await issueRow(page, ISSUE.title).click()
    await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()
    // Task Code changes tab, Impact tab and git branch badge are hidden when Git views are off
    await expect(page.getByRole('tab', { name: 'Code changes' })).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Impact' })).toHaveCount(0)
    await expect(page.getByText('branch:main')).toHaveCount(0)

    await openView(page, 'Progress')
    await expect(page.locator('[data-tour="progress-main"]')).toBeVisible()
  })

  test('choosing project manager hides Code flows & GitNexus pill and redirects off hidden view cleanly', async ({
    page,
    openDemo,
  }) => {
    await openDemo()
    await openView(page, 'Code flows')
    await expect(page.getByText('ImportTides').first()).toBeVisible()
    await expect(page.getByRole('button', { name: /^GitNexus/ })).toBeVisible()

    // Choose the role in Settings
    await page.getByRole('button', { name: 'Settings' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('For project managers').click()
    await expect(dialog.getByRole('radio', { name: /For project managers/ })).toBeChecked()
    await expect(dialog.getByRole('switch', { name: 'Git & PR / Code views', exact: true })).toHaveAttribute('aria-checked', 'false')
    await expect(dialog.getByRole('switch', { name: 'OpenSpec', exact: true })).toHaveAttribute('aria-checked', 'true')
    await expect(dialog.getByRole('switch', { name: 'Gas City', exact: true })).toHaveAttribute('aria-checked', 'true')
    await dialog.getByRole('button', { name: 'Close settings' }).click()

    // Code flows & GitNexus pill hidden, and app redirected cleanly to Progress
    await expect(mainNav(page).getByRole('button', { name: 'Code flows', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^GitNexus/ })).toHaveCount(0)
    await expect(page.locator('[data-tour="progress-main"]')).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Gas City', exact: true })).toBeVisible()

    // Switching one part says that it differs from the role
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await dialog.getByRole('switch', { name: 'Gas City', exact: true }).click()
    await expect(dialog.getByText('You changed some of the parts or tabs below.')).toBeVisible()
  })

  test('opening openspec-only demo scenario lands cleanly on OpenSpec without errors', async ({
    page,
    openDemo,
  }) => {
    await openDemo({ scenario: 'openspec-only' })

    // Lands on OpenSpec view with changes visible
    await expect(page.getByText('add-berth-reservations').first()).toBeVisible()

    // One tab says that the project has no Beads. The other issue views are not listed.
    await expect(mainNav(page).getByRole('button', { name: 'All', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Focus', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'Ready', exact: true })).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Progress', exact: true })).toBeVisible()

    // Progress works cleanly without Beads
    await openView(page, 'Progress')
    await expect(page.locator('[data-tour="progress-main"]')).toBeVisible()
  })

  test('opening gascity-only demo scenario lands cleanly on Gas City without errors', async ({
    page,
    openDemo,
  }) => {
    await openDemo({ scenario: 'gascity-only' })

    await expect(page.getByRole('heading', { name: 'port-city' })).toBeVisible()
    await expect(page.getByRole('tablist', { name: 'Gas City' })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Focus', exact: true })).toHaveCount(0)
    // The parts that are on stay in the navigation and explain how to start.
    await expect(mainNav(page).getByRole('button', { name: 'All', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Gas City', exact: true })).toBeVisible()
  })

  test('opening beads-only demo scenario lands cleanly on All tasks without errors', async ({
    page,
    openDemo,
  }) => {
    await openDemo({ scenario: 'beads-only' })

    await expect(issueRow(page, ISSUE.title)).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'All', exact: true })).toBeVisible()
  })

  test('a project without Beads opens plan documents and never asks for issues', async ({ page, openDemo }) => {
    await openDemo({ scenario: 'openspec-only' })
    await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
    await openTab(page, 'Overview')
    await expect(page.locator('[data-tour="openspec-change-overview"]')).toBeVisible()
    await expect(page.getByText('Next step')).toBeVisible()
    await expect(page.getByText('Linked issues')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Import/ })).toHaveCount(0)

    await page.getByRole('button', { name: 'Proposal', exact: true }).first().click()
    await expect(mainNav(page).getByRole('button', { name: 'Documents', exact: true })).toBeVisible()
    await expect(workspaceTabs(page)).toHaveCount(1)
    await expect(page.getByLabel('Issues')).toHaveCount(0)

    await workspaceTabs(page).hover()
    await page.getByRole('button', { name: 'Close tab', exact: true }).click()
    await expect(mainNav(page).getByRole('button', { name: 'Documents', exact: true })).toHaveCount(0)
    expect((await commandsAsked(page)).filter(command => /task|issue|beads|human|bdH/i.test(command))).toEqual([])
  })

  test('manager mode shows no Git details in any view and never asks Git or GitNexus', async ({ page, openDemo }) => {
    await openDemo()
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('dialog').getByText('For project managers').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Close settings' }).click()
    const before = (await commandsAsked(page)).length

    for (const view of ['Needs you', 'All', 'Focus', 'Ready', 'Progress', 'Health', 'Activity', 'OpenSpec', 'Gas City']) {
      await openView(page, view)
      if (view === 'All') await issueRow(page, ISSUE.title).click()
      await expect(page.locator('main, [data-tour], [role=tab], h1, h2, h3').first()).toBeVisible()
      await expect(page.locator('body')).not.toContainText(/GitNexus|worktree|branch:|pull request/i)
    }
    expect((await commandsAsked(page)).slice(before).filter(command => /git|symbol|process|commit|pull/i.test(command))).toEqual([])
  })

  test('an open Code changes tab goes away with the Git views, also in an OpenSpec change', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
    await openTab(page, 'Code changes')
    await expect(page.getByRole('region', { name: 'Commits' })).toBeVisible()
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('dialog').getByText('For project managers').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Close settings' }).click()
    await expect(page.getByRole('tab', { name: 'Code changes' })).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Requirements' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('region', { name: 'Commits' })).toHaveCount(0)
  })

  test('Settings fit a small window, with the switch knobs inside their track', async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openDemo()
    await page.getByRole('button', { name: 'Settings' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('switch', { name: 'Gas City', exact: true })).toBeVisible()
    expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0)

    const knobInside = () => dialog.getByRole('switch', { name: 'Gas City', exact: true }).evaluate(track => {
      const [outer, knob] = [track.getBoundingClientRect(), track.firstElementChild!.getBoundingClientRect()]
      return { inside: knob.left >= outer.left && knob.right <= outer.right, right: knob.left > outer.left + outer.width / 3 }
    })
    await expect.poll(knobInside).toEqual({ inside: true, right: true })
    await dialog.getByRole('switch', { name: 'Gas City', exact: true }).click()
    await expect.poll(knobInside).toEqual({ inside: true, right: false })
  })
})

test('every settings page fits its window, also in a small one', async ({ page, openDemo }) => {
  for (const [width, height] of [[1280, 800], [700, 560]]) {
    await page.setViewportSize({ width, height })
    await openDemo({ tracker: 'jira' })
    await page.getByRole('button', { name: 'Settings' }).click()
    const dialog = page.getByRole('dialog')
    const pages = dialog.getByRole('navigation', { name: 'Settings pages' }).getByRole('button')
    await expect(pages.first()).toBeVisible()
    for (const entry of await pages.all()) {
      await entry.click()
      const content = dialog.locator('[data-settings-section]')
      await expect(content).toBeVisible()
      expect(await content.evaluate(element => element.scrollWidth - element.clientWidth), await entry.textContent() ?? '').toBe(0)
      expect(await content.evaluate(element => element.clientHeight)).toBeGreaterThan(150)
    }
  }
})
