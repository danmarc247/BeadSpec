import { join } from 'node:path'
import { expect, test as base, type Locator, type Page } from '@playwright/test'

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

/** Types into the field that has just opened. Keys pressed before it has the focus would be lost. */
export async function typeText(page: Page, text: string) {
  await expect(page.locator('input:focus, textarea:focus, [contenteditable=true]:focus')).toHaveCount(1)
  await page.keyboard.type(text)
}

export const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main views' })
export async function openView(page: Page, name: string) {
  const match = name.startsWith('Needs you') ? { name: /^Needs you/ } : { name, exact: true }
  const mobile = page.getByRole('navigation', { name: 'Mobile views' })
  const drawerButton = page.getByRole('button', { name: 'Open navigation' })
  const nav = mainNav(page).or(mobile)
  await nav.or(drawerButton).waitFor()
  if (await mobile.isVisible() && !await mobile.getByRole('button', match).isVisible()) {
    await mobile.getByRole('button', { name: 'More views' }).click()
    await page.getByRole('dialog').getByRole('button', match).click()
    return
  }
  if (!await mainNav(page).isVisible() && await drawerButton.isVisible()) {
    await drawerButton.click()
    await mainNav(page).waitFor()
  }
  await nav.getByRole('button', match).click()
}

/** Row of the issue list. Its accessible name also holds the status, id, labels and priority. */
export const issueRow = (page: Page, title: string) => page.getByLabel('Issues').getByRole('button', { name: title })
/** Nothing moves any more. Colours cannot be measured while a dialog fades in. */
export const still = (page: Page) => page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running'))

export const openTab = (page: Page, name: string) => page.getByRole('tab', { name }).click()
/** Tabs of the workspace, as opposed to the tabs inside an open issue. */
export const workspaceTabs = (page: Page) =>
  page.getByRole('list', { name: 'Tabs' }).getByRole('listitem')

export type SetupRole = 'manager' | 'developer'
export const setup = (page: Page) => page.locator('[data-tour="setup"]')
const ROLE_TITLES = { manager: /I plan and follow progress/, developer: /I write code/ }

/** Goes through the first setup, up to the page with this heading. `visit` runs on every page on the way. */
export async function walkSetup(page: Page, role: SetupRole, until: string | RegExp, project = true, visit?: (title: string) => Promise<void>) {
  const heading = setup(page).getByRole('heading', { level: 1 })
  await expect(heading).toHaveText('How will you use BeadSpec+?')
  await setup(page).getByRole('radio', { name: ROLE_TITLES[role] }).check({ force: true })
  for (let pages = 0; pages < 7; pages++) {
    // The title of the tools page depends on what was found.
    await expect(setup(page).locator('[aria-busy=true]')).toHaveCount(0)
    const title = await heading.innerText()
    const harbor = setup(page).getByRole('radio', { name: /^harbor/ })
    if (project && /project/.test(title) && pages < 3) await harbor.check({ force: true })
    await visit?.(title)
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

/** Computes WCAG 2.1 contrast ratio between a control's foreground color and its effective background. */
export async function measureContrast(locator: Locator): Promise<number> {
  return locator.evaluate((el) => {
    const parseColor = (raw: string): [number, number, number, number] => {
      const canvas = document.createElement('canvas')
      canvas.width = 1
      canvas.height = 1
      const ctx = canvas.getContext('2d')!
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = raw
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      return [r, g, b, a / 255]
    }
    const composite = (
      fg: [number, number, number, number],
      bg: [number, number, number, number],
    ): [number, number, number, number] => {
      const a = fg[3]
      return [
        Math.round(fg[0] * a + bg[0] * (1 - a)),
        Math.round(fg[1] * a + bg[1] * (1 - a)),
        Math.round(fg[2] * a + bg[2] * (1 - a)),
        1,
      ]
    }
    const chain: Element[] = []
    let cur: Element | null = el
    while (cur) {
      chain.unshift(cur)
      cur = cur.parentElement
    }
    let effectiveBg: [number, number, number, number] = [255, 255, 255, 1]
    for (const node of chain) {
      const bg = parseColor(getComputedStyle(node).backgroundColor)
      if (bg[3] > 0) effectiveBg = composite(bg, effectiveBg)
    }
    const fg = composite(parseColor(getComputedStyle(el).color), effectiveBg)
    const lum = ([r, g, b]: [number, number, number, number]) => {
      const channel = (c: number) => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }
    const l1 = lum(fg)
    const l2 = lum(effectiveBg)
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  })
}
