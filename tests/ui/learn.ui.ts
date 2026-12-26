import type { FrameLocator, Page } from '@playwright/test'
import { introductionsFor, stepsFor } from '../../src/lib/learn'
import { wordingFor, type HelpAudience } from '../../src/lib/help/types'
import { auditRegionContrast } from './contrast'
import { expect, openView, test, typeText } from './demo'

const learn = (page: Page) => page.getByRole('dialog', { name: 'Learn' })
const sample = (page: Page) => page.frameLocator('iframe[title="BeadSpec+ with the sample project Harbor"]')
const READERS: Record<HelpAudience, string> = { manager: 'Project manager', developer: 'Developer' }

/** The sample starts a second app, which takes longer on a busy machine. */
const STARTED = { timeout: 45_000 }
// The usual 30 seconds are for tests that load one app. These load it up to six times, and
// a limit below the one above would end the test before the sample may take that long.
test.describe.configure({ timeout: 120_000 })

async function openIntroduction(page: Page, title: string, audience: HelpAudience = 'developer') {
  await page.getByRole('button', { name: 'Learn what each tool does' }).click()
  await learn(page).getByRole('button', { name: READERS[audience] }).click()
  await learn(page).getByRole('tab', { name: 'Introductions' }).click()
  await learn(page).getByRole('button', { name: `Start: ${title}` }).click()
}

const row = (app: FrameLocator, id: string) => app.locator(`[data-issue-row="${id}"]`)
const cityTab = (app: FrameLocator, name: string) => app.getByRole('tab', { name, exact: true })

/** What a reader does who follows the text of the step. */
const ACT: Record<string, (app: FrameLocator) => Promise<void>> = {
  'beads.issue': app => row(app, 'harbor-4fd').click(),
  'beads.waits': app => app.getByRole('tab', { name: /^Dependencies/ }).click(),
  'beads.ready': app => app.getByRole('navigation', { name: 'Main views' }).getByRole('button', { name: 'Ready', exact: true }).click(),
  'beads.claim': app => app.getByRole('button', { name: 'Claim', exact: true }).click(),
  'beads.comment': async app => {
    await app.getByRole('textbox', { name: 'Add a comment' }).fill('Is the message clear for the clerk?')
    await app.getByRole('button', { name: 'Send', exact: true }).click()
  },
  'beads.decision': async app => {
    await app.getByRole('button', { name: /^Needs you/ }).click()
    await app.getByRole('button', { name: /^Decide the retention period/ }).click()
  },
  'beads.close': app => app.getByRole('button', { name: 'Close', exact: true }).click(),
  'beads.check': async app => {
    await app.getByRole('navigation', { name: 'Main views' }).getByRole('button', { name: 'Ready', exact: true }).click()
    await row(app, 'harbor-9k2.4').click()
  },
  'openspec.change': app => app.locator('[data-tour-item="add-berth-reservations"]').getByRole('button', { name: 'proposal' }).click(),
  'openspec.requirement': app => app.getByRole('article', { name: 'Reject overlapping reservations' }).getByRole('button', { name: 'Accept', exact: true }).click(),
  'openspec.difference': async app => {
    const article = app.getByRole('article', { name: 'Email delivery' })
    await article.getByRole('button', { name: 'Comment', exact: true }).click()
    await article.getByRole('textbox').fill('Is 1 minute realistic?')
    await article.getByRole('textbox').press('ControlOrMeta+Enter')
  },
  'openspec.issues': app => app.getByRole('button', { name: 'Open harbor-9k2' }).click(),
  'openspec.specs': app => app.getByRole('tab', { name: 'Specs' }).click(),
  'openspec.finish': app => app.getByRole('button', { name: 'Preview archive' }).click(),
  'openspec.check': app => app.getByRole('button', { name: 'Review offline-tablets' }).click(),
  'gitnexus.flow': app => app.getByRole('button', { name: /^CreateReservation → FormatRange/ }).click(),
  'gitnexus.callers': app => app.getByRole('button', { name: /^createReservation/ }).click(),
  'gitnexus.impact': app => app.getByRole('button', { name: 'mapConstraintError', exact: true }).click(),
  'gitnexus.limits': async app => {
    await app.getByRole('textbox', { name: 'Symbol name' }).fill('importTides')
    await app.getByRole('button', { name: 'Analyze' }).click()
  },
  'gitnexus.commit': async app => {
    await app.getByRole('region', { name: 'Commits' }).getByRole('button', { name: 'Reject overlapping reservations', exact: true }).click()
    await app.getByRole('button', { name: 'Impact of createReservation' }).click()
  },
  'gitnexus.index': app => app.getByRole('button', { name: /^GitNexus/ }).click(),
  'gitnexus.check': async app => {
    await app.getByRole('tab', { name: 'Impact' }).click()
    await app.getByRole('textbox', { name: 'Symbol name' }).fill('notifySkipper')
    await app.getByRole('button', { name: 'Analyze' }).click()
  },
  'agents.task': app => row(app, 'harbor-9k2.2').click(),
  'agents.connect': app => app.getByRole('button', { name: 'Install for Claude Code' }).click(),
  'agents.done': async app => {
    await app.locator('[data-tour="issue-facts"]').getByRole('button', { name: /closed/i }).click()
    await app.getByRole('button', { name: 'open', exact: true }).click()
  },
  'agents.memory': async app => {
    await app.getByRole('textbox', { name: 'Add a comment' }).fill('A stay that ends at 12:00 and one that starts at 12:00 must both be accepted.')
    await app.getByRole('button', { name: 'Send', exact: true }).click()
  },
  'agents.check': async app => {
    await app.getByRole('navigation', { name: 'Main views' }).getByRole('button', { name: 'Ready', exact: true }).click()
    await row(app, 'harbor-4fd').click()
  },
  'trackers.read': app => app.getByRole('button', { name: 'Read from Jira' }).click(),
  'trackers.differs': app => app.getByRole('button', { name: /Email the skipper and the agent/ }).click(),
  'trackers.missing': app => app.getByRole('button', { name: /Only in Jira/ }).click(),
  'trackers.open': app => app.getByRole('button', { name: 'Open bead' }).click(),
  'trackers.check': app => app.getByRole('button', { name: /Cache vessel lookups/ }).click(),
  'gas-city.city': app => cityTab(app, 'Agents').click(),
  'gas-city.work': app => app.getByRole('button', { name: /^Open Show the berth number/ }).click(),
  'gas-city.convoy': app => app.getByRole('button', { name: /^Clearer messages for skippers/ }).click(),
  'gas-city.orders': app => cityTab(app, 'Orders').click(),
  'gas-city.mail': app => app.getByRole('button', { name: 'Email or text message for skippers?' }).click(),
  'gas-city.cost': app => app.getByRole('button', { name: 'Commands' }).click(),
  'gas-city.real': app => app.getByText('Session pc-harbor-coder-1').click(),
  'gas-city.check': app => app.getByRole('button', { name: /Report files the tide importer/ }).first().click(),
}

for (const audience of ['manager', 'developer'] as const) {
  for (const intro of introductionsFor(audience)) {
    test(`${intro.id} for a ${audience}: every step points at its place and is done by doing it`, async ({ page, openDemo }) => {
      test.setTimeout(180_000)
      await openDemo()
      await openIntroduction(page, wordingFor(intro.title, audience), audience)
      const steps = stepsFor(intro, audience)
      const app = sample(page)
      const showMe = learn(page).getByRole('button', { name: 'Show me where' })
      for (const [index, step] of steps.entries()) {
        await test.step(step.id, async () => {
          await expect(learn(page).getByRole('heading', { name: wordingFor(step.title, audience) })).toBeFocused()
          await expect(showMe).toBeEnabled(STARTED)
          // Nothing is done before the reader acts, and the check gives no hint.
          await expect(learn(page).getByText('Try it', { exact: true })).toBeVisible()
          if (step.id === 'check') {
            await expect(app.locator('[data-learn-mark]')).toHaveCount(0)
            await showMe.click()
          }
          await expect(app.locator('[data-learn-mark]')).toBeInViewport()
          await ACT[`${intro.id}.${step.id}`](app)
          await expect(learn(page).getByText('Done', { exact: true })).toBeVisible()
          await learn(page).getByRole('button', { name: index === steps.length - 1 ? 'Finish' : 'Next', exact: true }).click()
        })
      }
      await expect(learn(page).getByRole('heading', { name: 'All steps done' })).toBeFocused()
      await learn(page).getByRole('button', { name: 'All introductions' }).click()
      await expect(learn(page).getByText(`${steps.length} of ${steps.length} steps done`)).toBeVisible()
    })
  }
}

test('a step can be stopped, resumed and repeated, and leaves the own project alone', async ({ page, openDemo }) => {
  await openDemo()
  const own = page.locator('[data-tour="issue-counts"]').first()
  const before = await own.innerText()
  await openIntroduction(page, 'Beads: the list of work')
  await learn(page).getByRole('button', { name: /^Step 4/ }).click()
  const claim = sample(page).getByRole('button', { name: 'Claim', exact: true })
  await claim.click(STARTED)
  await expect(learn(page).getByText('Done', { exact: true })).toBeVisible()

  await learn(page).getByRole('button', { name: 'Close', exact: true }).click()
  expect(await own.innerText()).toBe(before)
  await page.reload()
  await page.getByRole('button', { name: 'Learn what each tool does' }).click()
  await learn(page).getByRole('tab', { name: 'Introductions' }).click()
  await learn(page).getByRole('button', { name: /^Go on: Beads/ }).click()
  await expect(learn(page).getByRole('heading', { name: 'Take an issue before you start' })).toBeVisible()

  // Going away and back brings the sample back to the start of the step.
  await claim.click(STARTED)
  await learn(page).getByRole('button', { name: 'Next' }).click()
  await learn(page).getByRole('button', { name: 'Back' }).click()
  await expect(claim).toBeVisible(STARTED)
  await expect(learn(page).getByText('Try it', { exact: true })).toBeVisible()
})

test('the wording changes in place', async ({ page, openDemo }) => {
  await openDemo()
  await openIntroduction(page, 'OpenSpec: the written plan')
  await expect(learn(page).getByRole('heading', { name: 'A change is a folder with a plan' })).toBeVisible()
  await learn(page).getByRole('button', { name: 'Next' }).click()
  await learn(page).getByRole('button', { name: 'Project manager' }).click()
  await expect(learn(page).getByRole('heading', { name: 'A requirement can be checked' })).toBeVisible()
  await expect(learn(page).getByText('In a terminal')).toHaveCount(0)
  // The role of the app itself stays.
  await learn(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Main views' }).getByRole('button', { name: 'Code flows' })).toBeVisible()
})

test('F6 goes between the steps and the sample', async ({ page, openDemo }) => {
  await openDemo()
  await openIntroduction(page, 'Beads: the list of work')
  await expect(learn(page).getByRole('button', { name: 'Show me where' })).toBeEnabled(STARTED)
  const heading = learn(page).getByRole('heading', { name: 'An issue is one piece of work' })
  await expect(heading).toBeFocused()
  await page.keyboard.press('F6')
  await expect(page.locator('iframe')).toBeFocused()
  await page.keyboard.press('F6')
  await expect(heading).toBeFocused()
})

test('each tool view opens its introduction', async ({ page, openDemo }) => {
  await openDemo()
  for (const [view, title] of [['OpenSpec', 'OpenSpec: the written plan'], ['Gas City', 'Gas City: several agents at once'], ['Code flows', 'GitNexus: the map of the code']]) {
    await openView(page, view)
    await page.getByRole('button', { name: 'Introduction', exact: true }).click()
    await expect(learn(page).getByText(title)).toBeVisible()
    await learn(page).getByRole('button', { name: 'Close', exact: true }).click()
  }
})

/** Opens the picture of how the tools work together and gives its lines and moving dots. */
async function openPicture(page: Page) {
  await page.getByRole('button', { name: 'Learn what each tool does' }).click()
  await learn(page).getByRole('button', { name: 'Developer' }).click()
  await learn(page).getByRole('button', { name: 'How they work together' }).click()
  await expect(learn(page).locator('[data-flow]')).toHaveCount(3)
  return learn(page).locator('.flow-dot')
}

test('the arrows of the picture move once, in the direction of the work, and again when asked', async ({ page, openDemo }) => {
  await openDemo()
  const dots = await openPicture(page)
  await expect(dots).not.toHaveCount(0)
  // Where each dot is a little after its start and before its end, and when the last one ends.
  const moves = await dots.evaluateAll(elements => elements.map(element => {
    const [animation] = element.getAnimations()
    const { delay = 0, duration = 0 } = animation.effect!.getTiming()
    const at = (share: number) => {
      animation.pause()
      animation.currentTime = Number(delay) + Number(duration) * share
      return element.getBoundingClientRect().right
    }
    const move = { way: element.getAttribute('data-way'), right: at(0.8) > at(0.2), end: Number(delay) + Number(duration) }
    animation.play()
    return move
  }))
  expect(moves.length).toBeGreaterThan(0)
  for (const { way, right, end } of moves) {
    expect(right).toBe(way === 'forward')
    expect(end).toBeLessThan(5000)
  }
  await expect(dots).toHaveCount(0)

  await learn(page).getByRole('button', { name: 'With Gas City' }).focus()
  await page.keyboard.press('Enter')
  await expect(dots).toHaveCount(4)
  await learn(page).getByRole('button', { name: 'What does not happen automatically' }).click()
  await expect(dots).toHaveCount(0)
})

test('nothing moves when the system asks for less motion', async ({ page, openDemo }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openDemo()
  const dots = await openPicture(page)
  await expect(dots).toHaveCount(4)
  for (const dot of await dots.all()) await expect(dot).toBeHidden()
  await expect(learn(page).locator('.flow-head').first()).toBeVisible()
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the Learn page is readable in ${theme} and fits 720 px`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 720, height: 900 })
    await openDemo({ theme })
    await page.keyboard.press('F1')
    await page.getByRole('complementary', { name: 'Help' }).getByRole('button', { name: 'All topics' }).click().catch(() => {})
    await page.keyboard.press('Escape')
    await page.keyboard.press('ControlOrMeta+k')
    await typeText(page, 'Learn')
    await page.keyboard.press('Enter')
    await learn(page).locator('summary').first().click()
    const fits = () => learn(page).evaluate(element => [...element.querySelectorAll('*')].every(child => child.scrollWidth <= child.clientWidth + 1 || getComputedStyle(child).overflowX !== 'visible' || getComputedStyle(child).display === 'inline'))
    expect(await fits()).toBe(true)
    expect((await auditRegionContrast(page, '[data-tour="learn"]')).failures).toEqual([])
    await learn(page).getByRole('tab', { name: 'Introductions' }).click()
    await learn(page).getByRole('button', { name: /^Start: Beads/ }).click()
    await expect(learn(page).getByRole('button', { name: 'Show me where' })).toBeEnabled(STARTED)
    expect(await fits()).toBe(true)
    expect((await auditRegionContrast(page, '[data-tour="learn"]')).failures).toEqual([])
  })
}
