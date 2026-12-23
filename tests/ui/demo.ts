import { join } from 'node:path'
import { expect, test as base, type Page } from '@playwright/test'

export type DemoQuery = Record<string, string | number>

/**
 * Errors that React and Radix log on current main. Delete an entry when its cause is
 * fixed, and do not add new ones for new code.
 */
const KNOWN_ERRORS: RegExp[] = []

interface DemoFixtures {
  /**
   * Opens the demo with the URL options of src/demo/options.ts. The test fails at the end
   * if the page logged a new error, called an unmocked command or left the local server.
   */
  openDemo: (query?: DemoQuery) => Promise<void>
}

export const test = base.extend<DemoFixtures>({
  openDemo: async ({ page, baseURL }, use) => {
    const problems: string[] = []
    page.on('pageerror', error => problems.push(`uncaught: ${error.message}`))
    page.on('console', message => {
      const text = message.text()
      if (message.type() === 'error' && !KNOWN_ERRORS.some(known => known.test(text))) problems.push(`console: ${text}`)
    })
    page.on('request', request => {
      const url = request.url()
      if (/^(https?|wss?):/.test(url) && new URL(url).host !== new URL(baseURL!).host) problems.push(`outside request: ${url}`)
    })

    // A built demo is handed to the page directly. Over HTTP, filter software on the
    // machine can add its own scripts to the page.
    const files = process.env.DEMO_FILES
    if (files) {
      await page.route(`${baseURL}/**`, route => route.fulfill({ path: join(files, new URL(route.request().url()).pathname) }))
    }

    await use(async (query = {}) => {
      const params = new URLSearchParams(Object.entries(query).map(([key, value]) => [key, String(value)]))
      await page.goto(`/demo.html?${params}`)
    })

    expect(problems, 'errors reported by the page').toEqual([])
  },
})

export { expect }

export const THEMES = ['dark', 'light'] as const

/** An issue that has a description, dependencies, comments and commits. */
export const ISSUE = { id: 'harbor-9k2.2', title: 'Reject overlapping reservations at write time' }

export const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main views' })
export const openView = (page: Page, name: string) => mainNav(page).getByRole('button', { name, exact: true }).click()

/** Row of the issue list. Its accessible name also holds the status, id, labels and priority. */
export const issueRow = (page: Page, title: string) => page.getByLabel('Issues').getByRole('button', { name: title })
export const openTab = (page: Page, name: string) => page.getByRole('tab', { name }).click()
/** Tabs of the workspace, as opposed to the tabs inside an open issue. */
export const workspaceTabs = (page: Page) =>
  page.getByRole('tab').filter({ has: page.getByRole('button', { name: 'Close tab' }) })

export type SetupRole = 'manager' | 'developer'
export const setup = (page: Page) => page.locator('[data-tour="setup"]')
const ROLE_TITLES = { manager: /I plan and follow progress/, developer: /I write code/ }

/** Goes through the first setup, up to the page with this heading. */
export async function walkSetup(page: Page, role: SetupRole, until: string | RegExp, project = true) {
  const heading = setup(page).getByRole('heading', { level: 1 })
  await expect(heading).toHaveText('How will you use BeadSpec?')
  await setup(page).getByRole('radio', { name: ROLE_TITLES[role] }).check({ force: true })
  if (project) {
    await setup(page).getByRole('button', { name: 'Continue' }).click()
    await setup(page).getByRole('radio', { name: /^harbor/ }).check({ force: true })
  }
  for (let pages = 0; pages < 6; pages++) {
    const title = await heading.innerText()
    if (typeof until === 'string' ? title === until : until.test(title)) return
    await setup(page).locator('footer [data-variant=primary]').click()
    await expect(heading).not.toHaveText(title)
  }
  throw new Error(`The setup has no page ${String(until)}`)
}

export const addProject = (page: Page) => page.locator('[data-tour="add-project"]')
export async function openAddProject(page: Page, source?: 'WSL' | 'SSH' | 'Gas City') {
  await page.getByRole('button', { name: /^(Project: harbor|No project)$/ }).click()
  await page.getByRole('button', { name: '+ Add project…' }).click()
  if (source) await addProject(page).getByRole('radio', { name: source, exact: true }).check({ force: true })
}
