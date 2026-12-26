import { writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { ISSUE, THEMES, expect, issueRow, openTab, openView, test, walkSetup, workspaceTabs, typeText, type DemoQuery } from './demo'

// Images for the README and the docs, one per theme: <name>-dark.webp and <name>-light.webp.
// Names match docs-site/public/screenshots where the image has the same subject.
const OUTPUT_DIR = process.env.SCREENSHOT_DIR ?? 'build/screenshots'
const FORMAT = process.env.SCREENSHOT_FORMAT === 'png' ? 'png' : 'webp'
/** 0 keeps the size of the page, which shows how text really renders. */
const WIDTH = Number(process.env.SCREENSHOT_WIDTH ?? 1600)
/** One theme only, such as `oled`. The README and the docs use that one. */
const ONLY_THEME = process.env.SCREENSHOT_THEME

interface Shot {
  name: string
  query?: DemoQuery
  viewport?: { width: number; height: number }
  /** Bring the page into the state to capture, and wait until it shows. */
  prepare: (page: Page) => Promise<void>
}

const openIssue = async (page: Page) => {
  await issueRow(page, ISSUE.title).click()
  await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()
}

const openMapping = async (page: Page) => {
  await openView(page, 'Linear')
  await page.getByRole('button', { name: 'Read from Linear' }).click()
  await page.getByRole('list', { name: 'Issues and beads' }).getByRole('button', { name: /HAR-42/ }).click()
  await expect(page.getByRole('complementary', { name: 'Details' }).getByRole('button', { name: 'Open bead' })).toBeVisible()
}

const PHONE = { width: 390, height: 844 }
/** The Web View has no Gas City. */
const ON_PHONE: DemoQuery = { gascity: 'none' }

const SHOTS: Shot[] = [
  {
    name: 'mobile-needs-you', viewport: PHONE, query: ON_PHONE,
    prepare: async page => {
      await openView(page, 'Needs you')
      await expect(page.getByRole('button', { name: /Decide the retention period/ })).toBeVisible()
    },
  },
  {
    name: 'mobile-progress', viewport: PHONE, query: ON_PHONE,
    prepare: async page => {
      await openView(page, 'Progress')
      await expect(page.getByRole('region', { name: 'Working on now' })).toBeAttached()
    },
  },
  { name: 'mobile-work', viewport: PHONE, query: ON_PHONE, prepare: page => expect(page.getByText(ISSUE.title).first()).toBeVisible() },
  {
    name: 'board',
    prepare: async page => {
      await openView(page, 'Board')
      await expect(page.getByText(ISSUE.title).first()).toBeVisible()
    },
  },
  {
    name: 'costs',
    prepare: async page => {
      await openView(page, 'Costs')
      await expect(page.getByRole('heading', { name: /cost/i }).first()).toBeVisible()
    },
  },
  {
    name: 'environments-web',
    query: { environments: 'on' },
    prepare: async page => {
      await page.getByRole('button', { name: 'Settings', exact: true }).click()
      const settings = page.getByRole('dialog')
      await settings.getByRole('button', { name: 'Environments & Web View', exact: true }).click()
      await settings.getByRole('switch', { name: /Web View/ }).click()
    },
  },
  { name: 'task-list', prepare: page => expect(issueRow(page, ISSUE.title)).toBeVisible() },
  {
    name: 'start-here',
    prepare: async page => {
      await expect(page.getByRole('list', { name: 'Suggestions' }).getByRole('button')).toHaveCount(3)
    },
  },
  { name: 'task-detail', prepare: openIssue },
  {
    name: 'progress',
    prepare: async page => {
      await openView(page, 'Progress')
      await expect(page.getByRole('region', { name: 'Working on now' })).toBeVisible()
    },
  },
  {
    name: 'setup-tools',
    query: { scenario: 'first-run', gitnexus: 'off' },
    prepare: async page => {
      await walkSetup(page, 'developer', 'Tools for this project')
      await expect(page.getByRole('button', { name: 'Show ready work' })).toBeVisible()
    },
  },
  {
    name: 'first-setup',
    query: { scenario: 'first-run' },
    prepare: async page => {
      await walkSetup(page, 'developer', 'How will you use BeadSpec+?', false)
      await expect(page.getByRole('radio', { name: /I write code/ })).toBeChecked()
    },
  },
  {
    name: 'learn',
    prepare: async page => {
      await page.getByRole('button', { name: 'Learn what each tool does' }).click()
      const learn = page.getByRole('dialog', { name: 'Learn' })
      await learn.getByRole('tab', { name: 'Introductions' }).click()
      await learn.getByRole('button', { name: 'Start: Beads: the list of work' }).click()
      await learn.getByRole('button', { name: /^Step 2/ }).click()
      await expect(learn.getByRole('button', { name: 'Show me where' })).toBeEnabled({ timeout: 45_000 })
    },
  },
  {
    name: 'task-activity',
    prepare: async page => {
      await openIssue(page)
      await openTab(page, 'Activity')
      await expect(page.getByText('I reproduced this with two browsers').first()).toBeVisible()
    },
  },
  {
    name: 'notifications',
    query: { finished: 'history' },
    prepare: async page => {
      await openIssue(page)
      await page.getByRole('button', { name: /^Notifications/ }).click()
      await page.getByRole('button', { name: /^3 issues finished/ }).click()
      await expect(page.getByRole('list', { name: /^3 issues finished/ })).toBeVisible()
    },
  },
  {
    name: 'tools-updates',
    prepare: async page => {
      await page.getByRole('button', { name: 'Settings', exact: true }).click()
      const settings = page.getByRole('dialog')
      await settings.getByRole('button', { name: 'Tools & Updates', exact: true }).click()
      await settings.getByRole('button', { name: 'Check for updates' }).click()
      await expect(settings.getByRole('button', { name: 'Update all…' })).toBeVisible()
      await expect(settings.getByTestId('app-release')).toContainText('is available')
    },
  },
  {
    name: 'app-update',
    prepare: async page => {
      await page.getByRole('button', { name: 'Settings', exact: true }).click()
      const settings = page.getByRole('dialog')
      await settings.getByRole('button', { name: 'Tools & Updates', exact: true }).click()
      await settings.getByRole('button', { name: 'Check for updates' }).click()
      await settings.getByRole('button', { name: 'Download 0.6.1' }).click()
      await expect(settings.getByRole('button', { name: 'Install and restart' })).toBeEnabled({ timeout: 15_000 })
    },
  },
  {
    name: 'code-changes',
    prepare: async page => {
      await openIssue(page)
      await openTab(page, 'Code changes')
      await page.getByRole('region', { name: 'Commits' }).getByRole('button', { name: 'Reject overlapping reservations', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Impact of createReservation' })).toBeVisible()
    },
  },
  {
    name: 'dependency-graph',
    prepare: async page => {
      await openIssue(page)
      await openTab(page, 'Dependencies')
      await expect(page.locator('.react-flow__node').first()).toBeVisible()
    },
  },
  {
    name: 'workspace-split',
    prepare: async page => {
      await openIssue(page)
      await workspaceTabs(page).click({ button: 'right' })
      await page.getByRole('button', { name: 'Split Right' }).click()
      await page.getByText('Where do you want to start?').click()
      await issueRow(page, 'Berth reservations v2').click()
      await expect(page.getByRole('tab', { name: 'Dependencies' })).toHaveCount(2)
    },
  },
  {
    name: 'ready',
    prepare: async page => {
      await openView(page, 'Ready')
      await expect(page.getByRole('button', { name: /^Unblocks/ }).first()).toBeVisible()
    },
  },
  {
    name: 'openspec-browser',
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await expect(page.getByText('add-berth-reservations').first()).toBeVisible()
    },
  },
  {
    name: 'openspec-review',
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
      await page.getByRole('navigation', { name: 'Outline' }).getByRole('button', { name: /Email delivery/ }).click()
      await expect(page.getByRole('article', { name: 'Email delivery' })).toBeVisible()
    },
  },
  {
    name: 'health-checks',
    prepare: async page => {
      await openView(page, 'Health')
      await expect(page.getByText('checks found something to look at')).toBeVisible()
    },
  },
  {
    name: 'activity-feed',
    prepare: async page => {
      await openView(page, 'Activity')
      await expect(page.getByText('GitNexus index refreshed').first()).toBeVisible()
    },
  },
  {
    name: 'view-filters',
    prepare: async page => {
      await openView(page, 'Activity')
      await page.getByRole('textbox', { name: 'Search events' }).fill('harbor')
      await page.getByRole('button', { name: 'Source' }).click()
      await page.getByRole('checkbox', { name: /^Beads/ }).click()
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Event', exact: true }).click()
      await page.getByRole('checkbox', { name: /^Issue updated/ }).click()
      await page.getByRole('checkbox', { name: /^Issue created/ }).click()
      await expect(page.getByText(/^\d+ of 34 events$/).first()).toBeVisible()
    },
  },
  {
    name: 'process-browser',
    prepare: async page => {
      await openView(page, 'Code flows')
      await page.getByText('CreateReservation').first().click()
      await expect(page.getByText('mapConstraintError').first()).toBeVisible()
    },
  },
  {
    name: 'symbol-page',
    prepare: async page => {
      await openView(page, 'Code flows')
      await page.getByRole('button', { name: /^CreateReservation → FormatRange/ }).click()
      await page.getByRole('button', { name: /^createReservation/ }).click()
      await expect(page.getByRole('heading', { name: 'Callers (2)' })).toBeVisible()
    },
  },
  {
    name: 'tracker-mapping',
    query: { tracker: 'linear' },
    prepare: openMapping,
  },
  {
    name: 'tracker-widget',
    query: { tracker: 'linear' },
    prepare: async page => {
      await openView(page, 'Progress')
      const widget = page.locator('[data-tour="progress-tracker"]')
      await widget.getByRole('button', { name: 'Read from Linear' }).click()
      await expect(widget.getByText('Only in Linear')).toBeVisible()
      await widget.evaluate(element => element.scrollIntoView({ block: 'center' }))
    },
  },
  {
    name: 'tracker-issue',
    query: { tracker: 'linear' },
    prepare: async page => {
      await openIssue(page)
      const card = page.getByRole('region', { name: 'Linear issue' })
      await card.getByRole('button', { name: 'Read from Linear' }).click()
      await expect(card.getByRole('table')).toBeVisible()
    },
  },
  {
    name: 'tracker-setup',
    query: { tracker: 'linear', trackerState: 'no-token' },
    prepare: async page => {
      await openView(page, 'Linear')
      await page.getByRole('button', { name: 'Setup', exact: true }).click()
      await expect(page.getByLabel('Team key')).toBeVisible()
    },
  },
  {
    name: 'tracker-settings',
    query: { tracker: 'jira' },
    prepare: async page => {
      await page.getByRole('button', { name: 'Settings' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Task source' }).click()
      await expect(page.getByLabel('Project key')).toBeVisible()
    },
  },
  {
    name: 'tracker-problem',
    query: { tracker: 'github', trackerState: 'rate-limited' },
    prepare: async page => {
      await openView(page, 'GitHub')
      await page.getByRole('button', { name: 'Read from GitHub' }).click()
      await expect(page.getByRole('alert')).toBeVisible()
      await page.getByRole('list', { name: 'Issues and beads' }).getByRole('button').first().click()
    },
  },
  {
    name: 'gitnexus-setup',
    query: { gitnexus: 'off' },
    prepare: async page => {
      await openView(page, 'Code flows')
      await page.getByRole('button', { name: 'Install GitNexus' }).click()
      await expect(page.getByText('npm install -g gitnexus')).toBeVisible()
    },
  },
  {
    name: 'task-impact',
    prepare: async page => {
      await openIssue(page)
      await openTab(page, 'Impact')
      await page.getByRole('button', { name: 'mapConstraintError', exact: true }).click()
      await expect(page.getByRole('region', { name: 'Used by' })).toBeVisible()
    },
  },
  {
    name: 'gas-city',
    prepare: async page => {
      await openView(page, 'Gas City')
      await expect(page.getByText(/1 agent is working on a bead, 2 are stuck$/)).toBeVisible()
      await expect(page.getByText('Order refresh-tide-tables did not succeed')).toBeVisible()
    },
  },
  {
    name: 'gas-city-explained',
    prepare: async page => {
      await openView(page, 'Gas City')
      await openTab(page, 'What is Gas City?')
      await expect(page.getByText('How the parts fit together')).toBeVisible()
    },
  },
  {
    name: 'memory-browser',
    prepare: async page => {
      await openView(page, 'Memory')
      await expect(page.getByRole('list', { name: 'Notes' }).getByRole('button', { name: /^Work log/ }).first()).toBeVisible()
    },
  },
  {
    name: 'needs-you',
    prepare: async page => {
      await openView(page, 'Needs you')
      await page.getByRole('button', { name: /Decide the retention period/ }).click()
      await expect(page.getByRole('group', { name: 'Your choice' })).toBeVisible()
    },
  },
  {
    name: 'gas-city-stuck',
    prepare: async page => {
      await openView(page, 'Needs you')
      await page.getByRole('button', { name: /harbor-h1w is not picked up/ }).click()
      await expect(page.getByText('The worker cannot read its tasks')).toBeVisible()
    },
  },
  {
    name: 'gas-city-packs',
    prepare: async page => {
      await openView(page, 'Gas City')
      await openTab(page, 'Packs')
      await expect(page.getByRole('list', { name: 'Packs', exact: true }).getByText('8 commands').first()).toBeVisible()
    },
  },
  {
    name: 'gas-city-chat',
    query: { chat: 'running' },
    prepare: async page => {
      await openView(page, 'Gas City')
      await openTab(page, 'Chat')
      await expect(page.locator('[data-tour="chat-slack"]')).toContainText('Connected')
    },
  },
  {
    name: 'gas-city-send',
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
      await openTab(page, 'Overview')
      await page.getByRole('button', { name: 'Send to Gas City…' }).click()
      const send = page.getByRole('dialog', { name: /^Send to Gas City/ })
      await send.getByRole('radio', { name: /^harbor\/coder/ }).check({ force: true })
      await expect(send.getByText(/can cost money/)).toBeVisible()
    },
  },
  {
    name: 'gas-city-session',
    prepare: async page => {
      await openView(page, 'Gas City')
      await page.getByTitle('Look at the session of harbor/coder-1').click()
      await expect(page.getByRole('dialog').getByText('Running the whole test suite before I commit.')).toBeVisible()
    },
  },
  {
    name: 'command-palette',
    prepare: async page => {
      await expect(issueRow(page, ISSUE.title)).toBeVisible()
      await page.keyboard.press('ControlOrMeta+k')
      const palette = page.getByRole('dialog', { name: 'Command palette' })
      await expect(palette.getByRole('combobox')).toBeFocused()
      await page.keyboard.type('berth')
      await expect(palette.getByText('Berth reservations v2')).toBeVisible()
    },
  },
  {
    name: 'keyboard-shortcuts',
    prepare: async page => {
      await expect(issueRow(page, ISSUE.title)).toBeVisible()
      await page.keyboard.press('Shift+?')
      const help = page.getByRole('complementary', { name: 'Help' })
      await help.getByRole('button', { name: 'All topics' }).click()
      await help.getByRole('button', { name: 'Keyboard shortcuts' }).click()
      await expect(help.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeVisible()
    },
  },
  {
    name: 'help',
    prepare: async page => {
      await openIssue(page)
      await page.keyboard.press('F1')
      await expect(page.getByRole('heading', { name: 'The issue list' })).toBeVisible()
    },
  },
  {
    name: 'gitnexus-about',
    prepare: async page => {
      await openView(page, 'Code flows')
      await page.getByRole('button', { name: 'What is GitNexus?', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'How code becomes a map' })).toBeVisible()
    },
  },
  {
    name: 'settings',
    prepare: async page => {
      await expect(issueRow(page, ISSUE.title)).toBeVisible()
      await page.getByRole('button', { name: 'Settings' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
    },
  },
  {
    name: 'code-scan',
    prepare: async page => {
      await expect(issueRow(page, ISSUE.title)).toBeVisible()
      await page.keyboard.press('ControlOrMeta+k')
      await typeText(page, 'code scan')
      await page.keyboard.press('Enter')
      const scan = page.locator('[data-tour="code-scan"]')
      await scan.getByRole('button', { name: 'Choose a file…' }).click()
      await scan.getByRole('checkbox', { name: /^Rule js\/sql-injection/ }).check()
      await expect(scan.getByRole('button', { name: 'Create 2 issues' })).toBeEnabled()
    },
  },
  {
    name: 'quick-capture',
    query: { window: 'quick-capture' },
    viewport: { width: 560, height: 320 },
    prepare: async page => {
      await expect(page.getByText('branch:main')).toBeVisible()
      await page.getByRole('textbox').fill('Show tide times on the berth map')
    },
  },
  {
    name: 'coding-agents',
    viewport: { width: 1280, height: 1000 },
    prepare: async page => {
      await page.getByRole('button', { name: 'Settings' }).click()
      await page.getByRole('dialog').getByRole('button', { name: 'Coding agents', exact: true }).click()
      await page.getByRole('button', { name: 'Update for OpenCode' }).click()
      await expect(page.getByRole('region', { name: 'Update OpenCode?' })).toContainText('beadspec-mcp')
    },
  },
]

/** Scale a PNG to at most WIDTH pixels and encode it, with the browser's own codecs. */
async function convert(page: Page, png: Buffer): Promise<Buffer> {
  const converter = await page.context().newPage()
  const base64 = await converter.evaluate(async ({ source, width, type }) => {
    const image = new Image()
    image.src = `data:image/png;base64,${source}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width ? Math.min(width, image.width) : image.width
    canvas.height = Math.round((image.height * canvas.width) / image.width)
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL(type, 0.9).split(',')[1]
  }, { source: png.toString('base64'), width: WIDTH, type: `image/${FORMAT}` })
  await converter.close()
  return Buffer.from(base64, 'base64')
}

for (const theme of ONLY_THEME ? [ONLY_THEME] : THEMES) {
  for (const { name, query, viewport, prepare } of SHOTS) {
    test(`${name}-${theme}`, async ({ page, openDemo }, testInfo) => {
      if (viewport) await page.setViewportSize(viewport)
      // A fixed clock keeps dates in the images the same from run to run.
      await page.clock.setFixedTime('2026-11-05T14:00:00Z')
      await openDemo({ theme, ...query })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await prepare(page)
      await page.mouse.move(0, 0)

      const png = await page.screenshot({ animations: 'disabled', caret: 'hide' })
      // One folder per window size and scaling; the documentation has only one of each.
      const folder = join(OUTPUT_DIR, testInfo.project.name)
      await mkdir(folder, { recursive: true })
      await writeFile(join(folder, `${name}-${theme}.${FORMAT}`), await convert(page, png))
    })
  }
}
