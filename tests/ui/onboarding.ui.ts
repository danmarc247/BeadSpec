import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { addProject, expect, mainNav, openAddProject, setup, still, test, walkSetup, typeText } from './demo'

const FIRST = { scenario: 'first-run', gitnexus: 'off' }
const heading = (page: Page) => setup(page).getByRole('heading', { level: 1 })
/** Presses Tab until the control with this name has the focus. */
const tabTo = async (page: Page, name: RegExp) => {
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab')
    const focused = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement
      return element.getAttribute('aria-label') ?? (element instanceof HTMLInputElement ? element.labels?.[0]?.textContent : element.textContent) ?? ''
    })
    if (name.test(focused)) return
  }
  throw new Error(`Tab never reached ${String(name)}`)
}
/** Colours fade for a moment after a change. */
const overflow = (page: Page, area: string) => page.locator(area).evaluate(element =>
  [element, ...element.querySelectorAll('*')].filter(part => getComputedStyle(part).overflowX !== 'hidden' && !part.closest('pre') && part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 1)
    .filter(part => getComputedStyle(part).display !== 'inline').map(part => `${part.tagName}: ${part.textContent?.slice(0, 40)}`))

test('is only for people who are new', async ({ page, openDemo }) => {
  await openDemo({ scenario: 'no-project' })
  await expect(page.getByText('No project is open')).toBeVisible()
  await expect(setup(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Open the setup' }).click()
  await expect(heading(page)).toHaveText('How will you use BeadSpec+?')
  await page.keyboard.press('Escape')
  await expect(setup(page)).toHaveCount(0)
})

test('a developer gets through with the keyboard alone', async ({ page, openDemo }) => {
  await openDemo(FIRST)
  await expect(heading(page)).toBeFocused()
  await tabTo(page, /I plan and follow/)
  await page.keyboard.press('ArrowRight')
  await expect(setup(page).getByRole('radio', { name: /I write code/ })).toBeChecked()
  await tabTo(page, /^Continue$/)
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('How the tools fit together')
  await expect(heading(page)).toBeFocused()
  await tabTo(page, /^Continue$/)
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('Open a project')
  await expect(heading(page)).toBeFocused()
  await tabTo(page, /^harbor/)
  await page.keyboard.press('Space')
  await tabTo(page, /^Open harbor$/)
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('Tools for this project')
  await tabTo(page, /^More about Beads$/)
  await page.keyboard.press('Enter')
  const help = setup(page).getByRole('complementary', { name: 'Help' })
  await expect(help.getByRole('heading', { name: 'What is Beads?' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  await expect(setup(page).getByRole('button', { name: 'More about Beads' })).toBeFocused()
  await tabTo(page, /^Continue$/)
  await page.keyboard.press('Enter')
  await tabTo(page, /^Gas City$/)
  await page.keyboard.press('Space')
  await expect(setup(page).getByRole('switch', { name: 'Gas City' })).not.toBeChecked()
  await tabTo(page, /^Continue$/)
  await page.keyboard.press('Enter')
  await tabTo(page, /^Show ready work$/)
  await page.keyboard.press('Enter')
  await expect(setup(page)).toHaveCount(0)
  await expect(mainNav(page).getByRole('button', { name: 'Ready' })).toHaveAttribute('aria-current', 'page')
  await expect(mainNav(page).getByRole('button', { name: 'Gas City' })).toHaveCount(0)
})

for (const role of ['developer', 'manager'] as const) {
  test(`${role} can start work from Tools and resume setup later`, async ({ page, openDemo }) => {
    await openDemo(FIRST)
    const developer = role === 'developer'
    const tools = developer ? 'Tools for this project' : 'This computer has what you need'
    await walkSetup(page, role, tools)
    await tabTo(page, developer ? /^Show ready work$/ : /^Open Progress$/)
    await page.keyboard.press('Enter')
    await expect(setup(page)).toHaveCount(0)
    await expect(mainNav(page).getByRole('button', { name: developer ? 'Ready' : 'Progress', exact: true })).toHaveAttribute('aria-current', 'page')
    await page.keyboard.press('ControlOrMeta+k')
    await typeText(page, 'set up beadspec')
    await page.keyboard.press('Enter')
    await expect(heading(page)).toHaveText(tools)
  })
}

test('a manager ends on Progress', async ({ page, openDemo }) => {
  await openDemo(FIRST)
  await walkSetup(page, 'manager', 'Setup finished')
  await setup(page).getByRole('button', { name: 'Open Progress' }).click()
  await expect(page.getByRole('region', { name: 'Working on now' })).toBeVisible()
  await expect(mainNav(page).getByRole('button', { name: 'Code flows' })).toHaveCount(0)
})

test('comes back at the same page after a reload, and is found again when it was skipped', async ({ page, openDemo }) => {
  await openDemo(FIRST)
  await walkSetup(page, 'manager', 'What do you want to see?', false)
  await page.reload()
  await expect(heading(page)).toHaveText('What do you want to see?')
  await setup(page).getByRole('button', { name: 'Skip setup' }).click()
  await page.reload()
  await expect(page.getByText('No project is open')).toBeVisible()
  await expect(setup(page)).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+k')
  await typeText(page, 'set up beadspec')
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('What do you want to see?')
})

test('the help leads to the setup', async ({ page, openDemo }) => {
  await openDemo()
  await expect(mainNav(page)).toBeVisible()
  await page.keyboard.press('F1')
  await page.getByRole('searchbox', { name: 'Search the help' }).fill('onboarding')
  await page.getByRole('button', { name: /Go through the setup again/ }).click()
  await page.getByRole('button', { name: 'Open the setup' }).click()
  await expect(heading(page)).toBeFocused()
})

test('a project from the dialog is open in the setup afterwards', async ({ page, openDemo }) => {
  await openDemo(FIRST)
  await walkSetup(page, 'developer', 'Open a project', false)
  await setup(page).getByRole('button', { name: 'Connect over SSH' }).click()
  await addProject(page).getByLabel('Host', { exact: true }).fill('build-box')
  await addProject(page).getByRole('button', { name: 'Test connection' }).click()
  await addProject(page).getByText('ssh://build-box/srv/city/lighthouse').click()
  await addProject(page).getByRole('button', { name: 'Open lighthouse' }).click()
  await expect(addProject(page)).toHaveCount(0)
  await expect(setup(page).getByRole('radio', { name: /^lighthouse/ })).toBeChecked()
  await setup(page).getByRole('button', { name: 'Continue' }).click()
  await expect(setup(page).getByText('Install tools on the machine that hosts the project.')).toBeVisible()
})

test('an empty folder becomes a project with one agreed command', async ({ page, openDemo }) => {
  await openDemo({ scenario: 'empty', place: 'empty' })
  await openAddProject(page)
  await addProject(page).getByRole('button', { name: 'Choose a folder…' }).click()
  await addProject(page).getByRole('button', { name: 'Set up Beads here' }).click()
  await addProject(page).getByRole('button', { name: 'Run this command' }).click()
  await addProject(page).getByRole('button', { name: 'Open tidepool' }).click()
  await expect(page.getByRole('button', { name: 'Project: tidepool' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Create the first issue' })).toBeVisible()
})

test('the dialog returns the focus to the project menu', async ({ page, openDemo }) => {
  await openDemo()
  await openAddProject(page)
  await expect(addProject(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Project: harbor' })).toBeFocused()
})

test('stands still with reduced motion', async ({ page, openDemo }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openDemo(FIRST)
  await expect(heading(page)).toBeVisible()
  expect(await setup(page).evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0)
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`every page has readable text and fits 720 pixels (${theme})`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 600 })
    const pages = {
      manager: ['How will you use BeadSpec+?', 'How the work moves', 'Which project do you want to follow?', 'Beads is not installed', 'What do you want to see?', 'Setup finished'],
      developer: ['How will you use BeadSpec+?', 'How the tools fit together', 'Open a project', 'Tools on this computer', 'What do you want to use?', 'Setup finished'],
    } as const
    for (const role of ['manager', 'developer'] as const) {
      await page.context().clearCookies()
      await openDemo({ ...FIRST, theme, tools: 'missing' })
      // One walk passes every page. Starting again for each of them takes longer than a test may.
      await page.evaluate(() => localStorage.clear())
      await page.reload()
      const visited: string[] = []
      await walkSetup(page, role, 'Setup finished', false, async title => {
        visited.push(title)
        await still(page)
        const { checked, failures } = await auditRegionContrast(page, '[data-tour="setup"]')
        expect(checked, title).toBeGreaterThan(3)
        expect(failures, title).toEqual([])
        expect(await overflow(page, '[data-tour="setup"]'), title).toEqual([])
        await expect(setup(page).locator('footer [data-variant=primary]')).toBeInViewport({ ratio: 1 })
      })
      expect(visited).toEqual(pages[role])
    }
  })

  test(`the dialog has readable text and fits 720 pixels (${theme})`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 600 })
    for (const place of ['found', 'empty', 'plans-only', 'folder-missing', 'host-key-unknown', 'host-key-changed']) {
      await openDemo({ theme, place })
      const ssh = place.startsWith('host')
      await openAddProject(page, ssh ? 'SSH' : undefined)
      await addProject(page).getByLabel(ssh ? 'Host' : 'Folder', { exact: true }).fill(ssh ? 'build-box' : '/home/dev/code/tidepool')
      await addProject(page).getByRole('button', { name: ssh ? 'Test connection' : 'Check', exact: true }).click()
      await expect(addProject(page).locator('[role=alert], section[aria-label]').first()).toBeVisible()
      await still(page)
      const { checked, failures } = await auditRegionContrast(page, '[data-tour="add-project"]')
      expect(checked, place).toBeGreaterThan(8)
      expect(failures, place).toEqual([])
      expect(await overflow(page, '[data-tour="add-project"]'), place).toEqual([])
    }
  })
}

test('the pictures of the roles hold their content in a low window', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 800, height: 600 })
  await openDemo(FIRST)
  const roles = page.getByRole('radiogroup', { name: 'How will you use BeadSpec+?' })
  await expect(roles).toBeVisible()
  expect(await roles.locator('[aria-hidden]:has(> span)').evaluateAll(pictures => pictures.filter(picture => picture.scrollHeight > picture.clientHeight).length)).toBe(0)
})
