import { join } from 'node:path'
import { expect, test as base, type Page } from '@playwright/test'

export type DemoQuery = Record<string, string | number>

/**
 * Errors that React and Radix log on current main. Delete an entry when its cause is
 * fixed, and do not add new ones for new code.
 */
const KNOWN_ERRORS = [
  // CommandPalette has an aria-label but no Dialog title.
  /^`DialogContent` requires a `DialogTitle`/,
  // Arrow keys in TaskList open the preview from inside a state updater.
  /^Cannot update a component .* TaskList/s,
  // SplitContainer renders its panes in fragments without a key.
  /^Each child in a list should have a unique "key" prop.*SplitContainer/s,
]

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
export const issueRow = (page: Page, title: string) => page.getByRole('button', { name: title })
export const openTab = (page: Page, name: string) => page.getByRole('tab', { name }).click()
/** Tabs of the workspace, as opposed to the tabs inside an open issue. */
export const workspaceTabs = (page: Page) =>
  page.getByRole('tab').filter({ has: page.getByRole('button', { name: 'Close tab' }) })
