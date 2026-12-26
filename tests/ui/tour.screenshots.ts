import type { Page } from '@playwright/test'
import {
  ISSUE, addProject, expect, issueRow, mainNav, openAddProject, openTab, openView, setup, walkSetup, workspaceTabs,
  typeText, type DemoQuery, type SetupRole,
} from './demo'

// A tour of the app: every view with an entry opened, and every dialog. tour.pictures.ts takes
// a picture of each stop, and accessibility.ui.ts checks each for accessibility faults.

export interface Stop {
  name: string
  query?: DemoQuery
  viewport?: { width: number; height: number }
  /** Module preset of the Settings dialog. Managers get no Git views. */
  preset?: 'pm'
  /** Leave the pointer where `prepare` put it, for a picture of dragging. */
  keepPointer?: boolean
  /** Bring the page into the state to capture, and wait until it shows. */
  prepare: (page: Page) => Promise<void>
}

const loaded = (page: Page) => expect(issueRow(page, ISSUE.title)).toBeVisible()

const openIssue = async (page: Page) => {
  await issueRow(page, ISSUE.title).click()
  await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()
}

const dialog = (page: Page) => page.getByRole('dialog')

const openCodeScan = async (page: Page) => {
  await loaded(page)
  await page.keyboard.press('ControlOrMeta+k')
  await typeText(page, 'code scan')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-tour="code-scan"]')).toBeVisible()
}

const selectTwo = async (page: Page) => {
  await issueRow(page, ISSUE.title).click({ modifiers: ['ControlOrMeta'] })
  await issueRow(page, 'Tide table import drops the last row').click({ modifiers: ['ControlOrMeta'] })
  await expect(page.locator('[data-tour="bulk-actions"]')).toContainText('2 selected')
}

const openIssueMenu = async (page: Page) => {
  await openIssue(page)
  await page.locator(`[data-issue-row="${ISSUE.id}"]`).click({ button: 'right' })
  await expect(page.getByRole('menu', { name: `Actions for ${ISSUE.id}` })).toBeVisible()
}

const previewPriority = async (page: Page) => {
  await selectTwo(page)
  await page.keyboard.press('p')
  await typeText(page, 'p1')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: /^Set priority to/ })).toContainText('2 issues will change')
}

const openSettings = async (page: Page, section: string) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await dialog(page).getByRole('button', { name: section, exact: true }).click()
  await expect(dialog(page).getByRole('heading', { name: section, exact: true })).toBeVisible()
}

const openTrackerGuide = async (page: Page, tracker: string) => {
  await openSettings(page, 'Task source')
  await page.getByRole('button', { name: 'Open the guide' }).click()
  const guide = page.getByRole('dialog', { name: 'Connect an issue tracker' })
  await guide.getByRole('tab', { name: tracker }).click()
  return guide
}

const openCodingAgents = async (page: Page) => {
  await loaded(page)
  await page.keyboard.press('ControlOrMeta+k')
  await typeText(page, 'coding agents')
  await page.keyboard.press('Enter')
  await expect(dialog(page).getByRole('heading', { name: 'Coding agents' })).toBeVisible()
}

const openCityTab = async (page: Page, tab: string) => {
  await openView(page, 'Gas City')
  await openTab(page, tab)
}

const CHAT_STEPS = [
  ['use', 'What is chat good for?'], ['app', 'Slack or Discord?'], ['people', 'Who can write to the agents?'], ['create', 'Create the Slack app'],
  ['tokens', 'Enter the tokens'], ['install', 'Connect the city with Slack'], ['connect', 'Give channels their own agent'], ['test', 'Try it'],
] as const

/** Goes through the setup of chat up to the page with this title. */
const openChatStep = async (page: Page, until: string) => {
  await openCityTab(page, 'Chat')
  await page.getByRole('button', { name: 'Set up chat' }).click()
  const setup = page.locator('[data-tour="chat-setup"]')
  for (const [step, title] of CHAT_STEPS) {
    await expect(setup.getByRole('heading', { level: 1, name: title })).toBeVisible()
    if (title === until) return
    if (step === 'people') await setup.getByRole('checkbox').press('Space')
    if (step === 'tokens') {
      await setup.getByLabel('Bot token').fill('xoxb-made-up-0123456789')
      await setup.getByLabel('App-level token').fill('xapp-made-up-0123456789')
      await setup.getByLabel('Workspace ID').fill('T0HARBOR1')
    }
    if (step === 'install') {
      await setup.getByRole('button', { name: 'Run the commands' }).click()
      await expect(setup.getByText('Slack is set up.')).toBeVisible()
    }
    await setup.getByRole('button', { name: step === 'tokens' ? 'Save and continue' : 'Continue', exact: true }).click()
  }
}

const openHealthTab = async (page: Page, tab: string) => {
  await openView(page, 'Health')
  await openTab(page, tab)
}

const openImport = async (page: Page, change: string) => {
  await openView(page, 'OpenSpec')
  await page.locator('[data-testid="change-card"]').filter({ hasText: change }).getByRole('button', { name: /^Import/ }).click()
}

async function openFormula(page: Page, name: string) {
  await openHealthTab(page, 'Formulas')
  await page.getByRole('button', { name: `Start ${name}` }).click()
  await expect(dialog(page).getByRole('region', { name: 'Preview' })).toBeVisible()
}

const openChange = async (page: Page, change: string, tab?: string) => {
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: `Review ${change}` }).click()
  await expect(page.locator('[data-tour="openspec-requirement-review"]')).toBeVisible()
  if (tab) await openTab(page, tab)
}

const openLearn = async (page: Page, reader: 'Project manager' | 'Developer') => {
  await page.getByRole('button', { name: 'Learn what each tool does' }).click()
  await dialog(page).getByRole('button', { name: reader }).click()
}

/** A step of an introduction, with the sample project next to it. */
const openStep = async (page: Page, reader: 'Project manager' | 'Developer', title: string, step: number) => {
  await openLearn(page, reader)
  await openTab(page, 'Introductions')
  await dialog(page).getByRole('button', { name: `Start: ${title}` }).click()
  await dialog(page).getByRole('button', { name: new RegExp(`^Step ${step}`) }).click()
  await expect(dialog(page).getByRole('button', { name: 'Show me where' })).toBeEnabled({ timeout: 45_000 })
}

const checkLocal = async (page: Page, folder: string) => {
  await openAddProject(page)
  await addProject(page).getByLabel('Folder', { exact: true }).fill(folder)
  await addProject(page).getByRole('button', { name: 'Check', exact: true }).click()
}

const testSsh = async (page: Page) => {
  await openAddProject(page, 'SSH')
  await addProject(page).getByLabel('Host', { exact: true }).fill('build-box')
  await addProject(page).getByRole('button', { name: 'Test connection' }).click()
}

const findWsl = async (page: Page) => {
  await openAddProject(page, 'WSL')
  await addProject(page).getByRole('button', { name: 'Look for projects' }).click()
}

/** Downloads the new version of BeadSpec+ until its card shows `text`. */
const downloadApp = async (page: Page, text: string) => {
  await openSettings(page, 'Tools & Updates')
  await dialog(page).getByRole('button', { name: 'Check for updates' }).click()
  await dialog(page).getByRole('button', { name: 'Download 0.6.1' }).click()
  await expect(dialog(page).getByTestId('app-release')).toContainText(text, { timeout: 15_000 })
}

/** The tools of a project in another environment: Settings names where each command would run. */
const toolsOf = async (page: Page, project: string) => {
  await addProject(page).getByRole('radio', { name: new RegExp(project) }).check({ force: true })
  await addProject(page).getByRole('button', { name: `Open ${project}` }).click()
  await expect(page.getByRole('button', { name: `Project: ${project}` })).toBeVisible()
  await openSettings(page, 'Tools & Updates')
  await expect(dialog(page).getByTestId('tool-row-bd')).toBeVisible()
}

const previewCommand = async (page: Page, action: string, tool: string) => {
  await openSettings(page, 'Tools & Updates')
  await dialog(page).getByRole('button', { name: 'Check for updates' }).click()
  await dialog(page).getByRole('button', { name: action }).click()
  const command = dialog(page).getByTestId(`tool-command-preview-${tool}`)
  await expect(command).toBeVisible()
  await command.scrollIntoViewIfNeeded()
}

const updateAll = async (page: Page) => {
  await openSettings(page, 'Tools & Updates')
  await dialog(page).getByRole('button', { name: 'Check for updates' }).click()
  await dialog(page).getByRole('button', { name: 'Update all…' }).click()
  await dialog(page).getByTestId('update-all').scrollIntoViewIfNeeded()
}

/** Each guide, scrolled to what works and what does not. */
const ENVIRONMENTS = ['Herdr', 'OpenChamber', 'T3 Code', 'Paseo', 'Rex', 'Paradev', 'Orca'].map((name): Stop => ({
  name: `environment-${name.toLowerCase().replace(' ', '-')}`,
  query: { environments: 'on' },
  prepare: async page => {
    await openSettings(page, 'Agent environments')
    await dialog(page).getByRole('button', { name: `Guide for ${name}` }).click()
    await expect(dialog(page).getByRole('button', { name: 'Look again' })).toBeAttached()
    await dialog(page).getByRole('heading', { name: 'What works', exact: true }).evaluate(heading => heading.scrollIntoView())
  },
}))

const SETTINGS = ['Your view', 'Appearance', 'Notifications', 'Quick Capture', 'Tools & Updates', 'Task source', 'Coding agents', 'Agent environments', 'Editor', 'Binary Paths']

const VIEWS: Stop[] = [
  { name: 'all-narrow', viewport: { width: 720, height: 560 }, prepare: loaded },
  { name: 'all-narrow-issue', viewport: { width: 720, height: 560 }, prepare: async page => { await loaded(page); await issueRow(page, ISSUE.title).click() } },
  {
    name: 'all-start',
    prepare: page => expect(page.getByRole('list', { name: 'Suggestions' }).getByRole('button')).toHaveCount(3),
  },
  { name: 'all-details', prepare: openIssue },
  {
    name: 'all-dependencies',
    prepare: async page => {
      await openIssue(page)
      await openTab(page, 'Dependencies')
      await expect(page.locator('.react-flow__node').first()).toBeVisible()
    },
  },
  {
    name: 'all-activity',
    prepare: async page => {
      await openIssue(page)
      await openTab(page, 'Activity')
      await expect(page.getByText('I reproduced this with two browsers').first()).toBeVisible()
    },
  },
  {
    name: 'all-code-changes',
    prepare: async page => {
      await openIssue(page)
      await openTab(page, 'Code changes')
      await page.getByRole('region', { name: 'Commits' }).getByRole('button', { name: 'Reject overlapping reservations', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Impact of createReservation' })).toBeVisible()
    },
  },
  {
    name: 'all-impact',
    prepare: async page => {
      await openIssue(page)
      await openTab(page, 'Impact')
      await page.getByRole('button', { name: 'mapConstraintError', exact: true }).click()
      await expect(page.getByRole('region', { name: 'Used by' })).toBeVisible()
    },
  },
  {
    name: 'all-epic',
    prepare: async page => {
      await issueRow(page, 'Berth reservations v2').click()
      await expect(page.getByRole('heading', { name: 'Berth reservations v2' })).toBeVisible()
    },
  },
  {
    name: 'all-split',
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
    name: 'all-changed',
    query: { news: 'some' },
    prepare: async page => {
      await issueRow(page, ISSUE.title).click()
      await expect(page.getByRole('note', { name: 'Changes since your last look' })).toBeVisible()
    },
  },
  {
    name: 'all-changed-narrow',
    query: { news: 'some' },
    viewport: { width: 720, height: 720 },
    prepare: page => expect(page.getByText('7 changed since you last looked')).toBeVisible(),
  },
  {
    name: 'cards-status',
    query: { news: 'some', runs: 2 },
    prepare: async page => {
      await openView(page, 'Board')
      await page.locator('[data-board-card="harbor-4fd"]').click()
      await expect(page.getByRole('complementary', { name: 'Open issue' })).toBeVisible()
    },
  },
  {
    name: 'cards-run',
    query: { news: 'some', runs: 2 },
    prepare: async page => {
      await openView(page, 'Board')
      const run = page.locator('[data-board-column="open"] [data-run-row]').first()
      await run.scrollIntoViewIfNeeded()
      await run.click()
      await page.locator('[data-board-card="harbor-mol-1-approve"]').scrollIntoViewIfNeeded()
    },
  },
  {
    name: 'cards-plan',
    prepare: async page => {
      await openView(page, 'Board')
      await page.getByRole('button', { name: /^Columns:/ }).click()
      await page.getByRole('menuitemradio', { name: 'Plan' }).click()
      await expect(page.getByRole('heading', { name: 'No plan' })).toBeVisible()
    },
  },
  {
    name: 'cards-narrow',
    viewport: { width: 720, height: 720 },
    prepare: async page => {
      await openView(page, 'Board')
      await expect(page.locator('[data-board-card="harbor-4fd"]')).toBeVisible()
    },
  },
  {
    name: 'cards-narrow-issue',
    viewport: { width: 720, height: 720 },
    prepare: async page => {
      await openView(page, 'Board')
      await page.locator('[data-board-card="harbor-4fd"]').click()
      await expect(page.getByRole('button', { name: 'Back to the board' })).toBeVisible()
    },
  },
  {
    name: 'cards-drag',
    keepPointer: true,
    viewport: { width: 1100, height: 720 },
    prepare: async page => {
      await openView(page, 'Board')
      const from = (await page.locator('[data-board-card="harbor-4fd"]').boundingBox())!
      await page.mouse.move(from.x + 40, from.y + 12)
      await page.mouse.down()
      const to = (await page.locator('[data-board-column="in_progress"]').boundingBox())!
      await page.mouse.move(to.x + 120, to.y + 260, { steps: 8 })
    },
  },
  {
    name: 'plans-changed',
    query: { news: 'some' },
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await expect(page.getByText('3 changed since you last looked')).toBeVisible()
    },
  },
  {
    name: 'progress-since-visit',
    query: { news: 'some' },
    prepare: async page => {
      await openView(page, 'Progress')
      await page.getByRole('region', { name: 'Since your last visit' }).getByRole('button', { name: 'Show items' }).click()
    },
  },
  {
    name: 'focus',
    prepare: async page => {
      await openView(page, 'Focus')
      await issueRow(page, 'Cache vessel lookups by MMSI').click()
      await expect(page.getByRole('heading', { name: 'Cache vessel lookups by MMSI' })).toBeVisible()
    },
  },
  {
    name: 'ready',
    prepare: async page => {
      await openView(page, 'Ready')
      await issueRow(page, 'Expose reservation search endpoint').click()
      await expect(page.getByRole('heading', { name: 'Expose reservation search endpoint' })).toBeVisible()
    },
  },
  {
    name: 'workflow-runs',
    query: { runs: 2 },
    prepare: async page => {
      const run = page.getByRole('button', { name: /^Inspection of berth A7/ })
      await run.click()
      await issueRow(page, 'Check the piles of berth A7 under water').click()
      await expect(page.getByRole('heading', { name: 'Check the piles of berth A7 under water' })).toBeVisible()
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
    name: 'needs-you-worker',
    prepare: async page => {
      await openView(page, 'Needs you')
      await page.getByRole('button', { name: /harbor-h1w is not picked up/ }).click()
      await expect(page.getByText('The worker cannot read its tasks')).toBeVisible()
    },
  },
  {
    name: 'needs-you-repeated-mail',
    prepare: async page => {
      await openView(page, 'Needs you')
      await page.getByRole('button', { name: /BLOCKED: Cannot commit/ }).click()
      await page.getByText('The same message from before, twice').click()
    },
  },
  {
    name: 'progress',
    prepare: async page => {
      await openView(page, 'Progress')
      await expect(page.getByRole('region', { name: 'Working on now' })).toBeVisible()
    },
  },
  {
    name: 'progress-details',
    prepare: async page => {
      await openView(page, 'Progress')
      const holdsUp = page.getByRole('button', { name: /Holds up 5 items/ })
      await holdsUp.click()
      await expect(page.getByRole('button', { name: 'Storage layout for old positions' })).toBeVisible()
      await holdsUp.evaluate(element => element.scrollIntoView({ block: 'center' }))
    },
  },
  {
    name: 'progress-plans',
    prepare: async page => {
      await openView(page, 'Progress')
      await page.getByRole('button', { name: 'Show as table' }).click()
      await page.locator('[data-tour="progress-plans"]').evaluate(element => element.scrollIntoView({ block: 'start' }))
    },
  },
  {
    name: 'health-checks',
    prepare: async page => {
      await openView(page, 'Health')
      await expect(page.getByText('checks found something to look at')).toBeVisible()
      await page.getByText('What bd doctor answered').click()
    },
  },
  {
    name: 'health-not-available',
    query: { doctor: 'unsupported' },
    prepare: async page => {
      await openView(page, 'Health')
      await expect(page.getByText('Not available for this kind of database')).toBeVisible()
      await expect(page.getByText(/^(No problems found|\d+ checks? found|Everything that was checked)/)).toBeVisible()
    },
  },
  {
    name: 'all-finished',
    query: { scenario: 'all-closed' },
    prepare: page => expect(page.getByRole('button', { name: 'Show closed issues' })).toBeVisible(),
  },
  {
    name: 'health-findings',
    prepare: async page => {
      await openHealthTab(page, 'Worker findings')
      await expect(page.getByRole('button', { name: /^harbor-h1w/ })).toBeVisible()
    },
  },
  {
    name: 'health-formulas',
    prepare: async page => {
      await openHealthTab(page, 'Formulas')
      await expect(page.getByText('berth-inspection').first()).toBeVisible()
    },
  },
  {
    name: 'health-session',
    prepare: async page => {
      await openHealthTab(page, 'Sessions')
      await page.getByRole('button', { name: /^reservations API/ }).click()
      await expect(dialog(page)).toBeVisible()
    },
  },
  {
    name: 'health-review',
    prepare: async page => {
      await openHealthTab(page, 'Reviews')
      await page.getByRole('button', { name: /^PR 128/ }).click()
      await expect(page.getByText('swallows unknown errors')).toBeVisible()
    },
  },
  {
    name: 'activity',
    prepare: async page => {
      await openView(page, 'Activity')
      await page.getByText('Commit 4c1f0aa mentions harbor-9k2.2').first().click()
    },
  },
  {
    name: 'activity-filters',
    prepare: async page => {
      await openView(page, 'Activity')
      await page.getByRole('button', { name: 'Source' }).click()
      await page.getByRole('checkbox', { name: /^Beads/ }).click()
    },
  },
  {
    name: 'code-flow',
    prepare: async page => {
      await openView(page, 'Code flows')
      await page.getByRole('button', { name: /^CreateReservation → FormatRange/ }).click()
      await expect(page.getByText('mapConstraintError').first()).toBeVisible()
    },
  },
  {
    name: 'code-symbol',
    prepare: async page => {
      await openView(page, 'Code flows')
      await page.getByRole('button', { name: /^CreateReservation → FormatRange/ }).click()
      await page.getByRole('button', { name: /^createReservation/ }).click()
      await expect(page.getByRole('heading', { name: 'Callers (2)' })).toBeVisible()
    },
  },
  {
    name: 'gitnexus-about',
    prepare: async page => {
      await openView(page, 'Code flows')
      await page.getByRole('button', { name: 'What is GitNexus?', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'GitNexus draws a map of your code' })).toBeVisible()
    },
  },
  {
    name: 'memory',
    prepare: async page => {
      await openView(page, 'Memory')
      await expect(page.getByRole('list', { name: 'Notes' }).getByRole('button', { name: /^Work log/ }).first()).toBeVisible()
    },
  },
  {
    name: 'memory-home-folder',
    prepare: async page => {
      await openView(page, 'Memory')
      await page.getByRole('button', { name: 'Home folder' }).click()
      await page.getByRole('list', { name: 'Notes' }).getByRole('button', { name: /^Check of the plan/ }).first().click()
      await expect(dialog(page).getByText('"valid":true')).toBeVisible()
    },
  },
  {
    name: 'related-memories',
    prepare: async page => {
      await openIssue(page)
      await page.getByRole('button', { name: 'Related memories' }).click()
      await page.getByRole('button', { name: /Used an exclusion constraint/ }).first().click()
      await expect(page.getByText('Outcome: tests pass.')).toBeVisible()
      await page.getByText('Outcome: tests pass.').scrollIntoViewIfNeeded()
    },
  },
  {
    name: 'memory-entry',
    prepare: async page => {
      await openView(page, 'Memory')
      await page.getByRole('list', { name: 'Notes' }).getByRole('button', { name: /^Work log/ }).first().click()
      await expect(dialog(page).getByText('Outcome: tests pass.')).toBeVisible()
    },
  },
  {
    name: 'openspec-changes',
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await expect(page.getByText('add-berth-reservations').first()).toBeVisible()
    },
  },
  {
    name: 'openspec-specs',
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await openTab(page, 'Specs')
      const browser = page.locator('[data-tour="openspec-specs-browser"]')
      await browser.getByRole('button', { name: /notifications/ }).first().click()
      await expect(browser.getByRole('heading', { name: 'notifications' })).toBeVisible()
    },
  },
  {
    name: 'openspec-review',
    prepare: async page => {
      await openChange(page, 'add-berth-reservations')
      await page.getByRole('navigation', { name: 'Outline' }).getByRole('button', { name: /Email delivery/ }).click()
      await expect(page.getByRole('article', { name: 'Email delivery' })).toBeVisible()
    },
  },
  {
    name: 'openspec-overview',
    prepare: async page => {
      await openChange(page, 'add-berth-reservations', 'Overview')
      await expect(page.locator('[data-tour="openspec-next-step"]')).toBeVisible()
    },
  },
  {
    name: 'openspec-differences',
    prepare: async page => {
      await openChange(page, 'add-berth-reservations', 'Overview')
      const differences = page.locator('[data-tour="openspec-differences"]')
      await differences.getByRole('button', { name: 'harbor-9k2.3', exact: true }).click()
      const panel = page.locator('details').filter({ has: page.getByText('add-berth-reservations', { exact: true }) })
      await panel.locator('summary').first().click()
      const close = panel.getByRole('button', { name: 'Close issue harbor-9k2.3' })
      await expect(close).toBeVisible()
      await close.scrollIntoViewIfNeeded()
    },
  },
  {
    name: 'openspec-code-changes',
    prepare: async page => {
      await openChange(page, 'add-berth-reservations', 'Code changes')
      await page.getByRole('region', { name: 'Commits' }).getByRole('button', { name: 'Reject overlapping reservations', exact: true }).click()
    },
  },
  {
    name: 'openspec-document',
    prepare: async page => {
      await openChange(page, 'add-berth-reservations', 'Overview')
      await page.getByRole('button', { name: 'Proposal', exact: true }).first().click()
      await expect(workspaceTabs(page)).toHaveCount(1)
    },
  },
  {
    name: 'city-overview',
    prepare: async page => {
      await openView(page, 'Gas City')
      await expect(page.getByText('Order refresh-tide-tables did not succeed')).toBeVisible()
    },
  },
  {
    name: 'city-stuck-worker',
    prepare: async page => {
      await openView(page, 'Gas City')
      await page.getByText('Likely causes and what to do').click()
      await expect(page.getByText('The worker cannot read its tasks')).toBeVisible()
    },
  },
  {
    name: 'city-agents',
    prepare: async page => {
      await openCityTab(page, 'Agents')
      await page.getByRole('button', { name: 'session: what does it mean?' }).click()
      await expect(dialog(page)).toBeVisible()
    },
  },
  {
    name: 'city-agent-work',
    prepare: async page => {
      await openCityTab(page, 'Agents')
      await page.getByRole('button', { name: /^Open Show the berth number/ }).click()
      await expect(page.getByRole('tab', { name: 'Dependencies' })).toBeVisible()
    },
  },
  {
    name: 'city-rigs',
    prepare: async page => {
      await openCityTab(page, 'Rigs')
      await expect(page.getByRole('heading', { name: 'Add another project' })).toBeVisible()
    },
  },
  {
    name: 'city-convoys',
    prepare: async page => {
      await openCityTab(page, 'Convoys')
      await page.getByRole('button', { name: /^Clearer messages for skippers/ }).click()
    },
  },
  {
    name: 'city-orders',
    prepare: async page => {
      await openCityTab(page, 'Orders')
      await expect(page.getByRole('heading', { name: 'Your orders' })).toBeVisible()
    },
  },
  {
    name: 'city-mail',
    prepare: async page => {
      await openCityTab(page, 'Mail')
      await page.getByRole('button', { name: /^Reservation migration is ready/ }).click()
      await expect(page.getByRole('heading', { name: 'Reservation migration is ready' })).toBeVisible()
    },
  },
  {
    name: 'city-packs',
    prepare: async page => {
      await openCityTab(page, 'Packs')
      await expect(page.getByRole('list', { name: 'Packs', exact: true }).getByText('8 commands').first()).toBeVisible()
    },
  },
  {
    name: 'city-pack',
    prepare: async page => {
      await openCityTab(page, 'Packs')
      await page.getByRole('list', { name: 'Packs', exact: true }).getByRole('button', { name: 'slack-full', exact: true }).click()
      await expect(page.getByRole('heading', { level: 2, name: 'slack-full' })).toBeVisible()
    },
  },
  {
    name: 'city-pack-add',
    prepare: async page => {
      await openCityTab(page, 'Packs')
      await page.getByRole('list', { name: 'Packs', exact: true }).getByRole('button', { name: 'slack-full', exact: true }).click()
      await page.getByRole('button', { name: 'Add to port-city' }).click()
      await page.getByRole('button', { name: 'Show what changes' }).click()
      await expect(dialog(page).getByText('Starts without being asked')).toBeVisible()
      await expect(dialog(page).getByText('The command that BeadSpec+ runs')).toBeVisible()
    },
  },
  {
    name: 'city-pack-refused',
    query: { packs: 'refused' },
    prepare: async page => {
      await openCityTab(page, 'Packs')
      await page.getByRole('button', { name: 'Update gascity, Whole city' }).click()
      await expect(dialog(page).getByText('The city could not start with this change')).toBeVisible()
    },
  },
  {
    name: 'city-packs-broken',
    query: { packs: 'broken' },
    prepare: async page => {
      await openCityTab(page, 'Packs')
      await expect(page.getByText('Something is wrong with the packs of this city')).toBeVisible()
    },
  },
  {
    name: 'city-packs-offline',
    query: { packs: 'unreachable' },
    prepare: async page => {
      await openCityTab(page, 'Packs')
      await expect(page.getByText('The list of packs is not available')).toBeVisible()
    },
  },
  {
    name: 'city-activity',
    prepare: async page => {
      await openCityTab(page, 'Activity')
      await expect(page.getByText('The tide service answered 503')).toBeVisible()
    },
  },
  {
    name: 'city-explained',
    prepare: async page => {
      await openCityTab(page, 'What is Gas City?')
      await page.getByRole('button', { name: 'Supervisor', exact: true }).click()
    },
  },
]

const settled = (page: Page) => expect(setup(page).locator('[aria-busy=true]')).toHaveCount(0)

/** Every page of the first setup, as each role sees it. */
const setupOf = (role: SetupRole): Stop[] => {
  const page = (name: string, title: string | RegExp, options: { query?: DemoQuery; project?: boolean } = {}): Stop => ({
    name: `onboarding-${role}-${name}`,
    query: { scenario: 'first-run', gitnexus: 'off', ...options.query },
    prepare: async window => { await walkSetup(window, role, title, options.project); await settled(window) },
  })
  const [together, project, tools, parts] = role === 'manager'
    ? ['How the work moves', 'Which project do you want to follow?', 'This computer has what you need', 'What do you want to see?']
    : ['How the tools fit together', 'Open a project', 'Tools for this project', 'What do you want to use?']
  return [
    page('1-role', 'How will you use BeadSpec+?', { project: false }),
    page('2-together', together, { project: false }),
    page('3-project', project),
    page('3-project-none', project, { query: { found: 'none', gascity: 'none' }, project: false }),
    page('4-tools', tools),
    page('4-tools-missing', role === 'manager' ? 'Beads is not installed' : 'Tools on this computer', { query: { tools: 'missing' }, project: false }),
    page('5-parts', parts),
    page('6-finish', 'Setup finished'),
    page('6-finish-no-project', 'Setup finished', { project: false }),
  ]
}

const problem = (place: string, words: RegExp, prepare: (page: Page) => Promise<void>): Stop => ({
  name: `onboarding-add-problem-${place}`,
  query: { place },
  prepare: async page => { await prepare(page); await expect(addProject(page).getByRole('alert')).toContainText(words) },
})

const SETUP: Stop[] = [
  { name: 'onboarding-start', query: { scenario: 'first-run' }, prepare: page => expect(setup(page)).toBeVisible() },
  ...setupOf('manager'),
  ...setupOf('developer'),
  {
    name: 'onboarding-developer-4-tools-command', query: { scenario: 'first-run', gitnexus: 'off' },
    prepare: async page => {
      await walkSetup(page, 'developer', 'Tools for this project')
      await setup(page).getByRole('button', { name: 'Add GitNexus' }).click()
      await expect(setup(page).getByTestId('tool-command-preview-gitnexus')).toBeVisible()
    },
  },
  ...(['manager', 'developer'] as const).map((role): Stop => ({
    name: `onboarding-${role}-4-tools-help`, query: { scenario: 'first-run', gitnexus: 'off' },
    prepare: async page => {
      await walkSetup(page, role, role === 'manager' ? 'This computer has what you need' : 'Tools for this project')
      await setup(page).getByRole('button', { name: role === 'manager' ? 'More about Plans' : 'More about OpenSpec' }).click()
      await expect(setup(page).getByRole('heading', { name: 'What is OpenSpec?' })).toBeVisible()
    },
  })),
  {
    name: 'onboarding-add-local',
    prepare: async page => { await checkLocal(page, '/home/dev/code/tidepool'); await expect(addProject(page).getByRole('button', { name: 'Open tidepool' })).toBeVisible() },
  },
  { name: 'onboarding-add-wsl', prepare: async page => { await findWsl(page); await expect(addProject(page).getByText('Connected to Ubuntu')).toBeVisible() } },
  {
    name: 'onboarding-add-ssh',
    prepare: async page => { await testSsh(page); await addProject(page).getByRole('radio', { name: /lighthouse/ }).check({ force: true }) },
  },
  {
    name: 'onboarding-add-gascity',
    prepare: async page => { await openAddProject(page, 'Gas City'); await expect(addProject(page).getByRole('radiogroup', { name: 'Rigs on this computer' })).toBeVisible() },
  },
  { name: 'onboarding-add-plans-only', query: { place: 'plans-only' }, prepare: async page => { await checkLocal(page, '/home/dev/code/plans'); await expect(addProject(page).getByText('It has no Beads work list')).toBeVisible() } },
  { name: 'onboarding-add-empty', query: { place: 'empty' }, prepare: async page => { await checkLocal(page, '/home/dev/code/new-idea'); await expect(addProject(page).getByText('This folder has no work in it yet')).toBeVisible() } },
  {
    name: 'onboarding-add-beads', query: { place: 'empty' },
    prepare: async page => {
      await checkLocal(page, '/home/dev/code/new-idea')
      await addProject(page).getByRole('button', { name: 'Set up Beads here' }).click()
      await expect(addProject(page).getByText(/^bd init/)).toBeVisible()
    },
  },
  {
    name: 'onboarding-add-beads-failed', query: { place: 'empty', tools: 'failing' },
    prepare: async page => {
      await checkLocal(page, '/home/dev/code/new-idea')
      await addProject(page).getByRole('button', { name: 'Set up Beads here' }).click()
      await addProject(page).getByRole('button', { name: 'Run this command' }).click()
      await expect(addProject(page).getByRole('alert')).toContainText('exit code 1')
    },
  },
  {
    name: 'onboarding-add-beads-missing', query: { place: 'empty', tools: 'missing' },
    prepare: async page => {
      await checkLocal(page, '/home/dev/code/new-idea')
      await addProject(page).getByRole('button', { name: 'Set up Beads here' }).click()
      await expect(addProject(page).getByTestId('tool-command-preview-bd')).toBeVisible()
    },
  },
  problem('folder-missing', /does not exist/, page => checkLocal(page, '/home/dev/code/harbour')),
  problem('not-a-folder', /not a folder/, page => checkLocal(page, '/home/dev/code/notes.txt')),
  problem('no-permission', /do not have access/, page => checkLocal(page, '/srv/private')),
  problem('host-key-unknown', /is not confirmed yet/, testSsh),
  problem('host-key-changed', /has changed/, testSsh),
  problem('not-signed-in', /refused the sign-in/, testSsh),
  problem('host-not-found', /No computer/, testSsh),
  problem('host-unreachable', /does not answer/, testSsh),
  problem('ssh-missing', /not installed/, testSsh),
  problem('distribution-missing', /not installed/, findWsl),
  ...[{ width: 720, height: 600 }].flatMap((viewport): Stop[] => [
    ...setupOf('manager').slice(0, 3), ...setupOf('developer').slice(1, 2), ...setupOf('developer').slice(4, 7),
  ].map(stop => ({ ...stop, name: `${stop.name}-narrow`, viewport }))),
  { name: 'onboarding-add-ssh-narrow', viewport: { width: 720, height: 600 }, prepare: testSsh },
]

const setupPage = (page: Page) => expect(page.getByRole('article').getByRole('button', { name: 'Look again' })).toBeVisible()

/** What each view shows while its tool is missing, or not set up in the project. */
const missing = (name: string, view: string, query: DemoQuery, preset?: 'pm'): Stop => ({
  name: `setup-${name}`,
  query,
  preset,
  // High enough for the whole page.
  viewport: { width: 1280, height: 1500 },
  prepare: async page => { await openView(page, view); await setupPage(page) },
})

const MISSING: Stop[] = [
  missing('openspec-install', 'OpenSpec', { has: 'no-openspec', openspec: 'off' }),
  missing('openspec-project', 'OpenSpec', { has: 'no-openspec' }),
  missing('openspec-manager', 'OpenSpec', { has: 'no-openspec' }, 'pm'),
  missing('beads-install', 'All', { has: 'nothing', tools: 'missing' }),
  missing('beads-project', 'All', { has: 'nothing' }),
  missing('beads-manager', 'All', { has: 'nothing', tools: 'missing' }, 'pm'),
  missing('gas-city-install', 'Gas City', { gascity: 'not-installed' }),
  missing('gas-city-create', 'Gas City', { gascity: 'none' }),
  missing('gitnexus-install', 'Code flows', { gitnexus: 'off' }),
  missing('gitnexus-index', 'Code flows', { gitnexus: 'unindexed' }),
  missing('ruflo', 'Memory', { ruflo: 'off' }),
  missing('tracker', 'Linear', { tracker: 'unfinished' }),
  {
    name: 'setup-impact', query: { gitnexus: 'off' },
    prepare: async page => { await openIssue(page); await openTab(page, 'Impact'); await setupPage(page) },
  },
  {
    name: 'setup-sessions', query: { ruflo: 'off' },
    prepare: async page => { await openHealthTab(page, 'Sessions'); await setupPage(page) },
  },
]

const openTabMenu = async (page: Page, tab: string) => {
  await loaded(page)
  await mainNav(page).getByRole('button', { name: tab, exact: true }).click({ button: 'right' })
}

const TABS: Stop[] = [
  { name: 'tabs-menu', prepare: async page => { await openTabMenu(page, 'Focus'); await expect(page.getByRole('menuitem', { name: 'Hide this tab' })).toBeVisible() } },
  {
    name: 'tabs-undo',
    prepare: async page => {
      await openTabMenu(page, 'Focus')
      await page.getByRole('menuitem', { name: 'Hide this tab' }).click()
      await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible()
    },
  },
  {
    name: 'tabs-hidden-view',
    prepare: async page => {
      await openTabMenu(page, 'Activity')
      await page.getByRole('menuitem', { name: 'Hide this tab' }).click()
      await page.keyboard.press('ControlOrMeta+k')
      await typeText(page, 'what happened')
      await page.keyboard.press('Enter')
      await expect(page.getByRole('note')).toContainText('You hid this tab.')
    },
  },
  {
    name: 'tabs-settings',
    prepare: async page => {
      await openSettings(page, 'Your view')
      await dialog(page).getByRole('switch', { name: 'Activity tab', exact: true }).click()
      await dialog(page).getByRole('switch', { name: 'Reviews in Health' }).scrollIntoViewIfNeeded()
    },
  },
]

const DIALOGS: Stop[] = [
  { name: 'landing-no-project', query: { scenario: 'no-project' }, prepare: page => expect(page.getByRole('button', { name: 'Settings', exact: true })).toBeVisible() },
  { name: 'landing-manager', preset: 'pm', prepare: page => expect(mainNav(page).getByRole('button', { name: 'Code flows' })).toHaveCount(0) },
  {
    name: 'landing-manager-progress',
    preset: 'pm',
    prepare: async page => {
      await openView(page, 'Progress')
      await expect(page.getByRole('region', { name: 'Working on now' })).toBeVisible()
    },
  },
  {
    name: 'project-menu',
    prepare: async page => {
      await page.getByRole('button', { name: 'Project: harbor' }).click()
      await expect(page.getByRole('button', { name: '+ Add project…' })).toBeVisible()
    },
  },
  { name: 'tools-wsl', prepare: async page => { await findWsl(page); await toolsOf(page, 'breakwater') } },
  { name: 'tools-ssh', prepare: async page => { await testSsh(page); await toolsOf(page, 'lighthouse') } },
  { name: 'tools-install', query: { gitnexus: 'off' }, prepare: page => previewCommand(page, 'Install GitNexus', 'gitnexus') },
  { name: 'tools-update', prepare: page => previewCommand(page, 'Update OpenSpec', 'openspec') },
  {
    name: 'tools-updates',
    prepare: async page => {
      await openSettings(page, 'Tools & Updates')
      await dialog(page).getByRole('button', { name: 'Check for updates' }).click()
      await expect(dialog(page).getByTestId('app-release')).toContainText('is available')
      await expect(dialog(page).getByRole('button', { name: 'Update all…' })).toBeVisible()
    },
  },
  {
    name: 'tools-by-hand',
    prepare: async page => {
      await openSettings(page, 'Tools & Updates')
      await dialog(page).getByRole('button', { name: 'Check for updates' }).click()
      await dialog(page).getByTestId('tool-by-hand-t3code').scrollIntoViewIfNeeded()
    },
  },
  { name: 'app-update', prepare: page => downloadApp(page, 'its signature is correct') },
  {
    name: 'app-update-unsaved',
    prepare: async page => {
      await page.evaluate(() => localStorage.setItem('beadspec-quick-capture', JSON.stringify({ state: { title: 'Order new rope for the pier' }, version: 0 })))
      await downloadApp(page, 'Order new rope')
    },
  },
  { name: 'app-update-wrong-signature', query: { update: 'wrong-signature' }, prepare: page => downloadApp(page, 'does not match') },
  {
    name: 'app-update-command',
    query: { update: 'command' },
    prepare: async page => {
      await openSettings(page, 'Tools & Updates')
      await dialog(page).getByRole('button', { name: 'Check for updates' }).click()
      await expect(dialog(page).getByTestId('app-release')).toContainText('brew upgrade')
    },
  },
  { name: 'tools-update-all', prepare: page => updateAll(page) },
  {
    name: 'tools-update-all-done',
    query: { tools: 'working' },
    prepare: async page => {
      await updateAll(page)
      await dialog(page).getByRole('button', { name: /^Run \d updates$/ }).click()
      await expect(dialog(page).getByTestId('update-all')).toContainText('2 updated, 1 failed')
      await dialog(page).getByTestId('update-all').scrollIntoViewIfNeeded()
    },
  },
  {
    name: 'tools-update-all-lost',
    query: { tools: 'lost' },
    prepare: async page => {
      await updateAll(page)
      await dialog(page).getByRole('button', { name: /^Run \d updates$/ }).click()
      const problem = dialog(page).getByRole('alert').filter({ hasText: 'Could not look for the tools again' })
      await expect(problem).toBeVisible()
      await problem.scrollIntoViewIfNeeded()
    },
  },
  {
    name: 'tools-failed',
    query: { tools: 'failing' },
    prepare: async page => {
      await previewCommand(page, 'Update OpenSpec', 'openspec')
      await dialog(page).getByRole('button', { name: 'Run this command' }).click()
      const result = dialog(page).getByTestId('tool-result-openspec')
      await expect(result).toContainText('EACCES')
      await result.scrollIntoViewIfNeeded()
    },
  },
  ...SETTINGS.map((section): Stop => ({
    name: `settings-${section.toLowerCase().replace(/[^a-z]+/g, '-')}`,
    prepare: page => openSettings(page, section),
  })),
  ...ENVIRONMENTS,
  {
    name: 'open-in',
    query: { environments: 'on' },
    prepare: async page => {
      await openIssue(page)
      await page.getByRole('button', { name: 'Open in' }).click()
      await expect(page.getByTestId('prompt-preview')).toBeVisible()
    },
  },
  {
    name: 'settings-tracker-connected',
    query: { tracker: 'jira' },
    prepare: async page => {
      await openSettings(page, 'Task source')
      await expect(page.getByLabel('Project key')).toBeVisible()
    },
  },
  {
    name: 'settings-search',
    prepare: async page => {
      await openSettings(page, 'Your view')
      await dialog(page).getByRole('searchbox', { name: 'Search settings' }).fill('path')
      await expect(dialog(page).getByRole('button', { name: /gitnexus/ })).toBeVisible()
    },
  },
  {
    name: 'gas-city-stopped',
    query: { gascity: 'off' },
    prepare: async page => {
      await openView(page, 'Gas City')
      await expect(page.getByText('Gas City is not running')).toBeVisible()
    },
  },
  {
    name: 'gas-city-commands',
    prepare: async page => {
      await openView(page, 'Gas City')
      await page.getByRole('button', { name: 'Commands' }).click()
      await expect(dialog(page)).toBeVisible()
    },
  },
  {
    name: 'gas-city-send',
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
      await openTab(page, 'Overview')
      await page.getByRole('button', { name: 'Send to Gas City…' }).click()
      await dialog(page).getByRole('radio', { name: /^harbor\/coder/ }).check({ force: true })
      await expect(dialog(page).getByText(/can cost money/)).toBeVisible()
    },
  },
  {
    name: 'gas-city-sent',
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
      await openTab(page, 'Overview')
      await page.getByRole('button', { name: 'Send to Gas City…' }).click()
      await dialog(page).getByRole('radio', { name: /^harbor\/coder/ }).check({ force: true })
      await dialog(page).getByRole('button', { name: /^Send \d+/ }).click()
      await expect(dialog(page).getByText('Taken by harbor/coder-3')).toBeVisible({ timeout: 15_000 })
    },
  },
  {
    name: 'gas-city-session',
    prepare: async page => {
      await openView(page, 'Gas City')
      await page.getByTitle('Look at the session of harbor/coder-1').click()
      await expect(dialog(page).getByText('Running the whole test suite before I commit.')).toBeVisible()
    },
  },
  {
    name: 'gas-city-session-terminal',
    prepare: async page => {
      await openView(page, 'Gas City')
      await page.getByTitle('Look at the session of harbor/coder-1').click()
      await openTab(page, 'Terminal')
      await expect(dialog(page).getByText(/bypass permissions on/)).toBeVisible()
    },
  },
  {
    name: 'gas-city-stop',
    prepare: async page => {
      await openView(page, 'Gas City')
      await page.getByRole('button', { name: 'Pause, stop or reload port-city' }).click()
      await page.getByRole('menuitem', { name: 'Stop city…' }).click()
      await expect(dialog(page)).toBeVisible()
    },
  },
  {
    name: 'gas-city-run-order',
    prepare: async page => {
      await openView(page, 'Gas City')
      await openTab(page, 'Orders')
      await page.getByRole('button', { name: 'Run now… nightly-tests' }).click()
      await expect(dialog(page)).toBeVisible()
    },
  },
  {
    name: 'gas-city-run-steps',
    prepare: async page => {
      await openView(page, 'Gas City')
      await page.getByRole('button', { name: /^Steps of/ }).click()
      await expect(page.getByRole('img', { name: '2 of 5 steps done' })).toBeVisible()
    },
  },
  {
    name: 'gas-city-write-mail',
    prepare: async page => {
      await openView(page, 'Gas City')
      await openTab(page, 'Mail')
      await page.getByRole('button', { name: 'Write a message' }).click()
      await expect(dialog(page)).toBeVisible()
    },
  },
  {
    name: 'gitnexus-status',
    prepare: async page => {
      await page.getByRole('button', { name: /^GitNexus/ }).click()
      await expect(dialog(page)).toBeVisible()
    },
  },
  {
    name: 'openspec-new-change',
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await page.getByRole('button', { name: 'New change' }).click()
      await dialog(page).getByLabel('What should change, and why?').fill('Show tide times on the berth map')
      await expect(dialog(page).getByLabel('Name')).toHaveValue('show-tide-times-on-berth')
    },
  },
  {
    name: 'openspec-import',
    prepare: async page => {
      await openImport(page, 'rotate-webhook-keys')
      await expect(dialog(page).getByText('Creates 1 epic and 6 issues.')).toBeVisible()
    },
  },
  {
    name: 'openspec-import-again',
    prepare: async page => {
      await openImport(page, 'add-berth-reservations')
      await dialog(page).getByRole('button', { name: 'Rename the issue' }).click()
      await expect(dialog(page).getByText(/^The text of the task changed/)).toBeVisible()
    },
  },
  {
    name: 'openspec-import-order',
    prepare: async page => {
      await openImport(page, 'rotate-webhook-keys')
      await dialog(page).getByRole('checkbox', { name: '2.2 Document the rotation' }).uncheck()
      await dialog(page).getByRole('button', { name: 'One after another' }).click()
      await dialog(page).getByRole('button', { name: '1.3: Waits for 1.2' }).click()
      await expect(page.getByRole('checkbox', { name: /^1\.1 / }).last()).toBeVisible()
    },
  },
  {
    name: 'openspec-import-done',
    prepare: async page => {
      await openImport(page, 'rotate-webhook-keys')
      await dialog(page).getByRole('button', { name: 'Create 6 issues' }).click()
      await expect(dialog(page).getByText('Created 1 epic and 6 issues.')).toBeVisible()
    },
  },
  {
    name: 'openspec-prompt',
    prepare: async page => {
      await openChange(page, 'add-berth-reservations')
      await page.getByRole('button', { name: 'Copy prompt' }).click()
      await expect(page.getByTestId('change-prompt')).toBeVisible()
    },
  },
  {
    name: 'editor-chooser',
    prepare: async page => {
      await openChange(page, 'add-berth-reservations')
      await page.getByRole('button', { name: 'Open in editor' }).first().click()
      await dialog(page).getByRole('radio', { name: 'Another program' }).check({ force: true })
      await expect(dialog(page).getByLabel('Arguments')).toBeVisible()
    },
  },
  {
    name: 'editor-path',
    query: { editor: 'remote' },
    prepare: async page => {
      await openIssue(page)
      await openTab(page, 'Code changes')
      await page.getByRole('region', { name: 'Commits' }).getByRole('button', { name: 'Reject overlapping reservations', exact: true }).click()
      await page.getByRole('button', { name: /^Open .* in editor$/ }).click()
      await expect(page.getByRole('button', { name: 'Copy path' })).toBeVisible()
    },
  },
  {
    name: 'openspec-archive',
    prepare: async page => {
      await openChange(page, 'rotate-webhook-keys', 'Overview')
      await page.getByRole('button', { name: /Archive early|Preview archive/ }).click()
      await expect(dialog(page).getByText('openspec/changes/archive/')).toBeVisible()
    },
  },
  {
    name: 'openspec-clean-up',
    query: { leftovers: 'on' },
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await openTab(page, 'Clean up')
      await expect(page.getByText('Check failed')).toBeVisible()
    },
  },
  {
    name: 'openspec-archive-several',
    query: { leftovers: 'on' },
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await openTab(page, 'Clean up')
      await page.getByRole('checkbox', { name: 'Select all changes' }).check()
      await page.getByRole('button', { name: 'Archive 2 changes…' }).click()
      await expect(dialog(page).getByText(/^Requirements in 1 spec/).first()).toBeVisible()
    },
  },
  {
    name: 'openspec-archive-several-done',
    query: { leftovers: 'on' },
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await openTab(page, 'Clean up')
      await page.getByRole('checkbox', { name: 'Select all changes' }).check()
      await page.getByRole('button', { name: 'Archive 2 changes…' }).click()
      await dialog(page).getByRole('button', { name: 'Archive 2 changes' }).click()
      await expect(dialog(page).getByText('2 of 2 changes archived.')).toBeVisible()
    },
  },
  {
    name: 'openspec-check-all',
    prepare: async page => {
      await openView(page, 'OpenSpec')
      await page.getByRole('button', { name: 'Check all' }).click()
      await expect(dialog(page).getByText(/have errors|follow the OpenSpec format/)).toBeVisible()
    },
  },
  { name: 'connecting', query: { scenario: 'connecting' }, prepare: page => expect(page.getByText(/connecting/i).first()).toBeVisible() },
  { name: 'connection-failed', query: { scenario: 'connect-error' }, prepare: page => expect(page.getByRole('heading', { name: 'Could not open harbor' })).toBeVisible() },
  {
    name: 'shared-server-health',
    query: { scenario: 'shared-server' },
    prepare: async page => {
      await openView(page, 'Health')
      await expect(page.getByText('The issues are on a shared Beads server.')).toBeVisible()
    },
  },
  { name: 'shared-server-refused', query: { scenario: 'shared-server-refused' }, prepare: page => expect(page.getByText('password = YOUR_TOKEN')).toBeVisible() },
  {
    name: 'beads-missing',
    query: { scenario: 'bd-missing' },
    prepare: async page => {
      await openView(page, 'Health')
      await expect(page.getByText('The program bd is missing')).toBeVisible()
    },
  },
  {
    name: 'edit-description',
    prepare: async page => {
      await openIssue(page)
      await page.getByRole('region', { name: 'Description' }).getByRole('button', { name: 'Edit' }).click()
      await expect(page.getByRole('textbox', { name: 'Description, markdown source' })).toBeVisible()
    },
  },
  {
    name: 'task-picker',
    prepare: async page => {
      await openIssue(page)
      await page.getByRole('region', { name: 'Description' }).getByRole('button', { name: 'Edit' }).click()
      await page.getByRole('button', { name: 'Link an issue' }).click()
      await page.getByPlaceholder('Search tasks to reference…').fill('berth')
      await expect(dialog(page).getByText('Berth map is unreadable')).toBeVisible()
    },
  },
  {
    name: 'status-menu',
    prepare: async page => {
      await openIssue(page)
      await page.getByRole('button', { name: 'in progress', exact: true }).click()
    },
  },
  {
    name: 'close-blocked-issue',
    prepare: async page => {
      await issueRow(page, 'Show wind warnings on the arrivals board').click()
      await page.getByRole('button', { name: 'open', exact: true }).click()
      await dialog(page).getByRole('button', { name: 'closed', exact: true }).click()
      await expect(page.locator('[data-tour="change-dialog"]')).toBeVisible()
    },
  },
  {
    name: 'new-issue',
    prepare: async page => {
      await loaded(page)
      await page.keyboard.press('n')
      const form = page.getByRole('dialog', { name: /^New issue/ })
      await form.getByLabel('Title').fill('Berth map shows the wrong pier')
      await expect(form.getByText('Maybe this exists already:')).toBeVisible()
    },
  },
  {
    name: 'new-issue-created',
    prepare: async page => {
      await loaded(page)
      await page.keyboard.press('n')
      await page.getByRole('dialog', { name: /^New issue/ }).getByLabel('Title').fill('Berth map shows the wrong pier')
      await page.keyboard.press('Enter')
      await expect(page.getByRole('dialog', { name: /was created/ })).toBeVisible()
    },
  },
  {
    name: 'issue-fields',
    prepare: async page => {
      await issueRow(page, 'Rotate the webhook signing key without downtime').click()
      await expect(page.getByRole('region', { name: 'Notes' })).toBeVisible()
    },
  },
  {
    name: 'issue-add-field',
    prepare: async page => {
      await openIssue(page)
      await page.getByRole('button', { name: 'Add a field' }).click()
      await expect(page.getByRole('menuitem', { name: 'Acceptance criteria' })).toBeVisible()
    },
  },
  {
    name: 'issue-due-date',
    prepare: async page => {
      await openIssue(page)
      await page.getByRole('button', { name: /^Due date:/ }).click()
      await expect(page.getByRole('dialog', { name: 'Due date' })).toBeVisible()
    },
  },
  {
    name: 'due-filter',
    prepare: async page => {
      await page.getByRole('button', { name: 'Due', exact: true }).click()
      await page.getByRole('checkbox', { name: /^Overdue/ }).click()
      await expect(issueRow(page, 'Login redirect loops')).toContainText('overdue')
    },
  },
  {
    name: 'progress-due',
    prepare: async page => {
      await openView(page, 'Progress')
      await page.locator('[data-tour="progress-due"]').scrollIntoViewIfNeeded()
    },
  },
  {
    name: 'needs-you-overdue',
    prepare: async page => {
      await openView(page, 'Needs you')
      await page.locator('[data-tour="needs-you-list"]').getByRole('button', { name: /^Login redirect loops/ }).click()
      await page.getByRole('button', { name: 'New due date…' }).click()
      await expect(page.getByRole('dialog', { name: 'New due date' })).toBeVisible()
    },
  },
  {
    name: 'issue-text-conflict',
    query: { edits: 'conflict' },
    prepare: async page => {
      await issueRow(page, 'Rotate the webhook signing key without downtime').click()
      await page.getByRole('button', { name: 'Edit design' }).click()
      await page.getByRole('textbox', { name: 'Design, markdown source' }).fill('Keep two keys at the same time. The old one expires after 24 hours.')
      await page.keyboard.press('ControlOrMeta+Enter')
      await expect(page.getByRole('group', { name: 'The other version' })).toBeVisible()
    },
  },
  {
    name: 'issue-date-conflict',
    query: { edits: 'conflict' },
    prepare: async page => {
      await openIssue(page)
      await page.getByRole('button', { name: /^Due date:/ }).click()
      await page.getByRole('dialog', { name: 'Due date' }).getByRole('button', { name: /^In two weeks/ }).click()
      await expect(page.getByRole('button', { name: 'Use mine' })).toBeVisible()
    },
  },
  {
    name: 'issue-connect-menu',
    prepare: async page => {
      await openIssueMenu(page)
      await page.getByRole('menuitem', { name: 'Connect to another issue' }).click()
      await expect(page.getByRole('menuitem', { name: 'Duplicate of…' })).toBeVisible()
    },
  },
  {
    name: 'issue-duplicate-form',
    prepare: async page => {
      await openIssueMenu(page)
      await page.getByRole('menuitem', { name: 'Connect to another issue' }).click()
      await page.getByRole('menuitem', { name: 'Duplicate of…' }).click()
      await typeText(page, 're')
      await expect(dialog(page).getByRole('option').nth(1)).toBeVisible()
    },
  },
  {
    name: 'issue-note-form',
    prepare: async page => {
      await openIssueMenu(page)
      await page.getByRole('menuitem', { name: 'Add a note…' }).click()
      await typeText(page, 'The harbour office confirmed the rule on the phone.')
    },
  },
  {
    name: 'issue-notes',
    prepare: async page => {
      await openIssueMenu(page)
      await page.getByRole('menuitem', { name: 'Add a note…' }).click()
      await typeText(page, 'The harbour office confirmed the rule on the phone.')
      await page.getByRole('button', { name: 'Add note' }).click()
      await expect(page.getByRole('region', { name: 'Notes' })).toBeVisible()
    },
  },
  {
    name: 'issue-delete-question',
    prepare: async page => {
      await openIssue(page)
      await selectTwo(page)
      await page.locator(`[data-issue-row="${ISSUE.id}"]`).click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Delete' }).click()
      await expect(page.getByRole('dialog', { name: 'Delete 2 issues?' })).toBeVisible()
    },
  },
  {
    name: 'issue-deleted',
    prepare: async page => {
      await issueRow(page, 'Tide table import drops the last row').click()
      await page.locator(`[data-issue-row="${ISSUE.id}"]`).click({ button: 'right' })
      await page.getByRole('menuitem', { name: 'Delete' }).click()
      await expect(page.getByText(`${ISSUE.id} deleted.`)).toBeVisible()
    },
  },
  {
    name: 'issue-menu',
    prepare: async page => {
      await issueRow(page, ISSUE.title).click({ button: 'right' })
      await expect(page.getByRole('menu', { name: `Actions for ${ISSUE.id}` })).toBeVisible()
    },
  },
  { name: 'bulk-selection', prepare: selectTwo },
  { name: 'bulk-preview', prepare: previewPriority },
  {
    name: 'bulk-changed',
    prepare: async page => {
      await previewPriority(page)
      await page.keyboard.press('Enter')
      await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeVisible()
    },
  },
  {
    name: 'bulk-undone',
    prepare: async page => {
      await previewPriority(page)
      await page.keyboard.press('Enter')
      await expect(dialog(page)).toBeHidden()
      await page.keyboard.press('ControlOrMeta+z')
      await expect(page.getByText('Undone: 2 issues.')).toBeVisible()
    },
  },
  {
    name: 'start-workflow',
    prepare: async page => {
      await openFormula(page, 'berth-inspection')
      await dialog(page).getByLabel('berth (required)').fill('A7')
      await dialog(page).getByLabel('diver').selectOption('Yes')
      await expect(dialog(page).getByText('Creates 8 issues')).toBeVisible()
    },
  },
  {
    name: 'start-workflow-problem',
    prepare: async page => {
      await openFormula(page, 'berth-inspection')
      await dialog(page).getByLabel('berth (required)').fill('pier 7')
      await dialog(page).getByLabel('days').fill('soon')
      await expect(dialog(page).getByRole('alert')).toHaveCount(2)
    },
  },
  {
    name: 'start-workflow-done',
    prepare: async page => {
      await openFormula(page, 'incident-review')
      await dialog(page).getByRole('button', { name: 'Create 4 issues' }).click()
      await expect(dialog(page)).toContainText('incident-review was started')
    },
  },
  {
    name: 'store-memory',
    prepare: async page => {
      await openView(page, 'Memory')
      await page.getByRole('button', { name: 'Store memory entry' }).click()
      await expect(dialog(page)).toBeVisible()
    },
  },
  {
    name: 'progress-report',
    prepare: async page => {
      await openView(page, 'Progress')
      await page.getByRole('button', { name: 'Choose report format' }).click()
      await expect(dialog(page)).toBeVisible()
    },
  },
  ...(['new', 'unfinished', 'running', 'failed', 'blocked', 'discord'] as const).map(chat => ({
    name: `gas-city-chat-${chat}`,
    query: { chat },
    prepare: async (page: Page) => {
      await openCityTab(page, 'Chat')
      await expect(page.locator('[data-tour="gas-city-chat"] h3').first()).toBeVisible()
    },
  })),
  ...CHAT_STEPS.map(([name, title]) => ({
    name: `chat-setup-${name}`,
    query: { chat: 'new' },
    prepare: async (page: Page) => { await openChatStep(page, title) },
  })),
  {
    name: 'chat-setup-narrow',
    query: { chat: 'new' },
    viewport: { width: 720, height: 700 },
    prepare: async page => { await openChatStep(page, 'Connect the city with Slack') },
  },
  {
    name: 'chat-setup-discord',
    query: { chat: 'new' },
    prepare: async page => {
      await openChatStep(page, 'Slack or Discord?')
      const setup = page.locator('[data-tour="chat-setup"]')
      await setup.getByRole('radio', { name: /Discord/ }).press('Space')
      await setup.getByRole('button', { name: 'Continue' }).click()
      await setup.getByRole('checkbox').press('Space')
      await setup.getByRole('button', { name: 'Continue' }).click()
      await expect(setup.getByRole('heading', { level: 1, name: 'Add Discord to the city' })).toBeVisible()
    },
  },
  {
    name: 'chat-remove',
    query: { chat: 'running' },
    prepare: async page => {
      await openCityTab(page, 'Chat')
      await page.getByRole('button', { name: 'Remove', exact: true }).click()
      await expect(dialog(page).getByTestId('chat-command')).toBeVisible()
    },
  },
  {
    name: 'tracker-mapping',
    query: { tracker: 'linear' },
    prepare: async page => {
      await openView(page, 'Linear')
      await page.getByRole('button', { name: 'Read from Linear' }).click()
      await page.getByRole('list', { name: 'Issues and beads' }).getByRole('button', { name: /HAR-42/ }).click()
      await expect(page.getByRole('region', { name: 'This project' })).toBeVisible()
    },
  },
  ...(['1-what', '2-use', '3-reads', '4-licence', '5-install', '6-index', '7-try'] as const).map((name, steps): Stop => ({
    name: `sessions-guide-${name}`,
    prepare: async page => {
      await openSettings(page, 'Coding agents')
      await dialog(page).getByRole('switch', { name: 'Search past sessions' }).click()
      const guide = page.locator('[data-tour="sessions-wizard"]')
      for (let step = 0; step < steps; step++) {
        if (step === 3) await guide.getByRole('checkbox').check()
        if (step === 4) await guide.getByRole('button', { name: 'Look again' }).click()
        if (step === 5) await guide.getByRole('button', { name: 'Read all sessions' }).click()
        await guide.locator('[data-variant=primary]').last().click()
      }
      await expect(guide).toContainText(`Step ${steps + 1} of 7`)
      if (steps === 4) await expect(guide).toContainText('CASS was not found')
    },
  })),
  {
    name: 'sessions-results',
    query: { sessions: 'old' },
    prepare: async page => {
      await openView(page, 'Past sessions')
      await page.getByRole('searchbox', { name: 'Search past sessions' }).fill('reservations')
      await page.keyboard.press('Enter')
      await page.getByRole('list', { name: 'Results' }).getByRole('button', { name: /All tests pass|touching/ }).last().click()
      await expect(page.getByRole('region', { name: 'Named in this part' })).toBeVisible()
    },
  },
  {
    name: 'sessions-not-installed',
    query: { sessions: 'not-installed' },
    prepare: async page => {
      await openView(page, 'Past sessions')
      await expect(page.getByText('CASS was not found on this computer')).toBeVisible()
    },
  },
  {
    name: 'sessions-no-index',
    query: { sessions: 'no-index' },
    prepare: async page => {
      await openView(page, 'Past sessions')
      await expect(page.getByRole('button', { name: 'Read all sessions' })).toBeVisible()
    },
  },
  {
    name: 'sessions-issue',
    query: { sessions: 'ready' },
    prepare: async page => {
      await openIssue(page)
      const section = page.getByRole('region', { name: 'Past sessions' })
      await section.getByRole('button', { name: 'Past sessions' }).click()
      await expect(section.getByRole('button', { name: 'Show all in Past sessions' })).toBeVisible()
      await section.evaluate(element => element.scrollIntoView({ block: 'center' }))
    },
  },
  {
    name: 'sessions-settings',
    query: { sessions: 'ready' },
    prepare: async page => {
      await openSettings(page, 'Coding agents')
      await dialog(page).locator('[data-setting="CASS"]').evaluate(element => element.scrollIntoView({ block: 'center' }))
      await expect(dialog(page)).toContainText('Version 0.12.0 was found')
    },
  },
  {
    name: 'tracker-progress',
    query: { tracker: 'jira' },
    prepare: async page => {
      await openView(page, 'Progress')
      const widget = page.locator('[data-tour="progress-tracker"]')
      await widget.getByRole('button', { name: 'Read from Jira' }).click()
      await expect(widget.getByText('Only in Jira')).toBeVisible()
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
      await expect(card.getByRole('row', { name: /^Title/ })).toBeVisible()
      await card.evaluate(element => element.scrollIntoView({ block: 'center' }))
    },
  },
  {
    name: 'tracker-setup',
    query: { tracker: 'none', trackerState: 'no-token' },
    prepare: async page => {
      await openView(page, 'Progress')
      await page.getByRole('button', { name: 'Choose a tracker' }).click()
      await dialog(page).getByRole('radio', { name: 'Jira' }).check({ force: true })
      await dialog(page).getByRole('button', { name: 'Continue' }).click()
      await expect(dialog(page).getByLabel('Project key')).toBeVisible()
    },
  },
  {
    name: 'tracker-form-own-server',
    query: { tracker: 'gitlab', trackerState: 'no-token' },
    prepare: async page => {
      await openView(page, 'GitLab')
      await page.getByRole('button', { name: 'Setup', exact: true }).click()
      await expect(dialog(page).getByLabel('Address', { exact: true })).toBeVisible()
    },
  },
  {
    name: 'tracker-guide-cloud',
    query: { tracker: 'none' },
    prepare: async page => { await openTrackerGuide(page, 'Jira') },
  },
  {
    name: 'tracker-guide-own-server',
    query: { tracker: 'none' },
    prepare: async page => {
      const guide = await openTrackerGuide(page, 'GitLab')
      await guide.getByRole('radio', { name: /^Self-managed or Dedicated/ }).check({ force: true })
      await guide.getByLabel('Address of your GitLab').fill('https://company.example/gitlab')
    },
  },
  ...['Keep the token for the next start', 'Errors and how to fix them', 'Copy issues with bd'].map((title, index) => ({
    name: `tracker-guide-${['token', 'errors', 'copy'][index]}`,
    query: { tracker: 'none' },
    prepare: async (page: Page) => {
      const guide = await openTrackerGuide(page, 'GitHub')
      const part = guide.getByText(title, { exact: true })
      await part.click()
      await part.evaluate(element => element.scrollIntoView({ block: 'start' }))
    },
  })),
  {
    name: 'coding-agents-install',
    prepare: async page => {
      await openCodingAgents(page)
      await dialog(page).getByRole('button', { name: 'Install for Claude Code' }).click()
      await expect(dialog(page).getByRole('region', { name: 'Set up Claude Code?' })).toBeVisible()
    },
  },
  {
    name: 'progress-counting',
    prepare: async page => {
      await openView(page, 'Progress')
      await page.getByRole('button', { name: 'How this is counted' }).click()
      await expect(page.getByText('How progress is counted')).toBeVisible()
    },
  },
  ...[
    { name: 'progress', view: 'Progress' },
    { name: 'openspec', view: 'OpenSpec' },
    { name: 'code-flows', view: 'Code flows' },
    { name: 'reviews', view: 'Health', tab: 'Reviews' },
    { name: 'sessions', view: 'Health', tab: 'Sessions' },
    { name: 'worker-findings', view: 'Health', tab: 'Worker findings' },
  ].map(({ name, view, tab }): Stop => ({
    name: `filters-narrow-${name}`,
    viewport: { width: 720, height: 720 },
    prepare: async page => {
      await openView(page, view)
      if (tab) await openTab(page, tab)
      const bar = page.locator('[data-tour="view-filters"]')
      await bar.getByRole('textbox').fill('re')
      await expect(bar.getByRole('status')).toHaveText(/ of /)
    },
  })),
  {
    name: 'code-scan-start',
    prepare: async page => { await openCodeScan(page) },
  },
  {
    name: 'code-scan-findings',
    prepare: async page => {
      await openCodeScan(page)
      await dialog(page).getByRole('button', { name: 'Choose a file…' }).click()
      await dialog(page).getByRole('checkbox', { name: /^Rule js\/sql-injection/ }).check()
    },
  },
  {
    name: 'code-scan-imported',
    prepare: async page => {
      await openCodeScan(page)
      await dialog(page).getByRole('button', { name: 'Find comments' }).click()
      await dialog(page).getByRole('checkbox', { name: /^Rule FIXME/ }).check()
      await dialog(page).getByRole('button', { name: 'Create 1 issue' }).click()
      await expect(dialog(page)).toContainText('1 issue was created.')
    },
  },
  {
    name: 'new-issue-similar',
    prepare: async page => {
      await loaded(page)
      await page.keyboard.press('n')
      await dialog(page).getByLabel('Title').fill('Show tide times on the berth map')
      await expect(dialog(page).getByRole('region', { name: 'Similar issues' })).toBeVisible()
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
    name: 'command-palette',
    prepare: async page => {
      await loaded(page)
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
      await loaded(page)
      await page.keyboard.press('Shift+?')
      const help = page.getByRole('complementary', { name: 'Help' })
      await help.getByRole('button', { name: 'All topics' }).click()
      await help.getByRole('button', { name: 'Keyboard shortcuts' }).click()
      await expect(help.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeVisible()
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
    name: 'help-sheet',
    prepare: async page => {
      await openIssue(page)
      await page.keyboard.press('F1')
      await expect(page.getByRole('complementary', { name: 'Help' })).toBeVisible()
    },
  },
  {
    name: 'help-privacy',
    prepare: async page => {
      await openIssue(page)
      await page.keyboard.press('F1')
      const help = page.getByRole('complementary', { name: 'Help' })
      await help.getByRole('button', { name: 'All topics' }).click()
      await help.getByRole('searchbox', { name: 'Search the help' }).fill('privacy')
      await help.getByRole('button', { name: /^Privacy: what BeadSpec\+ sends/ }).click()
      await expect(help.getByRole('heading', { level: 2, name: 'Privacy: what BeadSpec+ sends' })).toBeVisible()
    },
  },
  {
    name: 'learn-tools',
    prepare: async page => {
      await openLearn(page, 'Developer')
      await dialog(page).locator('summary').first().click()
    },
  },
  {
    name: 'learn-tools-manager',
    prepare: page => openLearn(page, 'Project manager'),
  },
  {
    name: 'learn-together',
    prepare: async page => {
      await openLearn(page, 'Developer')
      await dialog(page).getByRole('button', { name: 'How they work together' }).click()
    },
  },
  {
    name: 'learn-introductions',
    prepare: async page => {
      await openLearn(page, 'Developer')
      await openTab(page, 'Introductions')
    },
  },
  { name: 'learn-step-beads', prepare: page => openStep(page, 'Developer', 'Beads: the list of work', 2) },
  { name: 'learn-step-openspec', prepare: page => openStep(page, 'Project manager', 'OpenSpec: the written plan', 3) },
  { name: 'learn-step-gas-city', prepare: page => openStep(page, 'Project manager', 'Gas City: several agents at once', 6) },
  { name: 'learn-step-gitnexus', prepare: page => openStep(page, 'Developer', 'GitNexus: the map of the code', 3) },
  { name: 'learn-step-agents', prepare: page => openStep(page, 'Developer', 'Coding agents: give them work and check it', 2) },
  {
    name: 'sample-project',
    prepare: async page => {
      await loaded(page)
      await page.keyboard.press('ControlOrMeta+k')
      await typeText(page, 'sample project')
      await page.keyboard.press('Enter')
      const sample = page.frameLocator('iframe')
      await sample.locator(`[data-issue-row="${ISSUE.id}"]`).click({ timeout: 45_000 })
      await expect(sample.getByText('Two clerks can reserve the same berth')).toBeVisible()
    },
  },
  { name: 'learn-step-trackers', prepare: page => openStep(page, 'Project manager', 'Jira and other trackers: issues from outside', 2) },
]

export const STOPS = [...VIEWS, ...DIALOGS, ...SETUP, ...MISSING, ...TABS]

/** Opens the app the way this stop needs it, and brings it into the state to look at. */
export async function visit({ query, viewport, preset, prepare }: Stop, page: Page, openDemo: (query?: DemoQuery) => Promise<void>, theme: string) {
  if (viewport) await page.setViewportSize(viewport)
  // A fixed clock keeps the dates the same from run to run.
  await page.clock.setFixedTime('2026-11-05T14:00:00Z')
  if (preset === 'pm') {
    await page.addInitScript(() => localStorage.setItem('beadspec:module-settings', JSON.stringify({ preset: 'pm', enableGitCodeViews: false })))
  }
  await openDemo({ theme, ...query })
  if (theme !== 'system') await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  await prepare(page)
}
