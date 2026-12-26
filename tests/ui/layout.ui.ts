import type { Locator, Page } from '@playwright/test'
import { ISSUE, expect, issueRow, openTab, openView, test, workspaceTabs, typeText } from './demo'
import { accessibilityProblems } from './accessibility'
import { auditRegionContrast } from './contrast'

// Faults that only show in a real browser: cut-off text, parts past the window, columns
// that do not line up. The smallest usual laptop window makes most of them visible.
test.use({ viewport: { width: 1280, height: 800 } })

const box = async (locator: Locator) => (await locator.boundingBox())!
const isInWindow = async (page: Page, locator: Locator) => {
  const { x, y, width, height } = await box(locator)
  const size = page.viewportSize()!
  return x >= 0 && y >= 0 && x + width <= size.width && y + height <= size.height
}

test('side panels reach from the top to the bottom of the window', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Memory')
  await page.getByRole('list', { name: 'Notes' }).getByRole('button', { name: /^Work log/ }).first().click()
  const panel = page.getByRole('dialog')
  await expect.poll(() => box(panel)).toMatchObject({ y: 0, height: 800 })
  await page.keyboard.press('Escape')

  await openView(page, 'Health')
  await openTab(page, 'Sessions')
  await page.getByRole('button', { name: /^reservations API/ }).click()
  await expect.poll(() => box(panel)).toMatchObject({ y: 0, height: 800 })
})

test('notes stand under the title of their issue, and fit a narrow window', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Memory')
  const notes = page.getByRole('list', { name: 'Notes' })
  await expect(notes.getByRole('heading', { name: 'Login redirect loops' })).toBeVisible()
  await page.setViewportSize({ width: 520, height: 700 })
  expect(await notes.evaluate(list => list.parentElement!.scrollWidth - list.parentElement!.clientWidth)).toBe(0)
  const cutOff = await notes.getByRole('button').evaluateAll(all => all.filter(note => note.scrollWidth > note.clientWidth).map(note => note.textContent))
  expect(cutOff).toEqual([])
})

test('the counting rules of Progress open inside the window', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Progress')
  await page.getByRole('button', { name: 'How this is counted' }).click()
  const rules = page.getByRole('dialog')
  await expect(rules).toBeVisible()
  await expect.poll(() => isInWindow(page, rules)).toBe(true)
})

test('short menus are as wide as their choices need', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  const menuWidth = async () => (await box(page.getByRole('dialog'))).width
  for (const name of ['in progress', 'Priority: P0 Critical']) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect.poll(menuWidth).toBeLessThan(200)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  await workspaceTabs(page).click({ button: 'right' })
  await expect.poll(menuWidth).toBeLessThan(200)
  await page.keyboard.press('Escape')
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: 'Status', exact: true }).click()
  await expect.poll(menuWidth).toBeLessThan(200)
})

test('the percentages of all plans and groups line up', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Progress')
  const values = page.locator('[data-tour="progress-plans"] li').getByText(/^\d+%$/)
  await expect(values.first()).toBeVisible()
  const edges = await values.evaluateAll(all => all.map(value => Math.round(value.getBoundingClientRect().right)))
  expect(edges.length).toBeGreaterThan(5)
  expect(new Set(edges).size).toBe(1)
})

test('Progress counts one and several items in proper sentences', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Progress')
  await expect(page.locator('[data-tour="progress-next"]')).toContainText('1 item waits for it.')
  await expect(page.locator('[data-tour="progress-next"]')).toContainText('2 items wait for it.')
  await expect(page.locator('[data-tour="progress-plans"]')).toContainText('1 waiting for its turn')
  await expect(page.locator('[data-tour="progress-plans"]')).toContainText('2 waiting for their turn')
})

test('the activity of an issue shows no cut-off issue ID', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await openTab(page, 'Activity')
  await expect(page.getByText('Dolt', { exact: true })).toBeVisible()
  await expect(page.getByText('harbor-', { exact: true })).toHaveCount(0)
})

test('the labels of a change card stay on one line', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'OpenSpec')
  const [blockedBy, blocking] = [page.getByText('Blocked by', { exact: true }), page.getByText('Blocking', { exact: true })]
  await expect(blockedBy.first()).toBeVisible()
  expect((await box(blockedBy.first())).height).toBe((await box(blocking.first())).height)
})

test('Quick Capture uses the font of the app', async ({ page, openDemo }) => {
  await openDemo({ window: 'quick-capture' })
  await expect(page.getByRole('textbox')).toBeFocused()
  expect(await page.evaluate(() => [...document.fonts].some(font => font.family.includes('Inter Variable')))).toBe(true)
})

test('an issue filed by a worker names the worker once', async ({ page, openDemo }) => {
  await openDemo()
  const row = issueRow(page, 'Outdated image decoder has a known vulnerability')
  await expect(row).toBeVisible()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('dialog').getByText('For project managers').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close settings' }).click()
  await expect(row.getByText('audit', { exact: true })).toHaveCount(1)
})

for (const width of [1024, 1280, 1440]) {
  test(`the counts in the top bar stay clear of their neighbours at ${width} px`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width, height: 800 })
    await openDemo({ issues: 3000, gitnexus: 'stale' })
    const total = page.getByRole('button', { name: /Clear all filters$/ })
    await expect(total).toContainText('30')
    const neighbour = page.getByRole('button', { name: /^GitNexus/ })
    await expect(neighbour).toBeVisible()
    const counts = page.locator('[data-tour="issue-counts"]').getByRole('button')
    const other = await box(neighbour)
    const overlapping = (await counts.all()).map(async count => {
      const { x, y, width: size, height } = await box(count)
      return x < other.x + other.width && other.x < x + size && y < other.y + other.height && other.y < y + height
    })
    expect(await Promise.all(overlapping)).not.toContain(true)
  })
}

test('all tabs of an issue are in reach in a split pane', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  await workspaceTabs(page).click({ button: 'right' })
  await page.getByRole('button', { name: 'Split Right' }).click()
  await page.getByText('Where do you want to start?').click()
  await issueRow(page, 'Berth reservations v2').click()
  const lists = page.getByRole('tablist').filter({ has: page.getByRole('tab', { name: 'Dependencies' }) })
  await expect(lists).toHaveCount(2)
  const hidden = await lists.evaluateAll(all => all.flatMap(list => {
    const { left, right } = list.getBoundingClientRect()
    return [...list.querySelectorAll('[role="tab"]')]
      .filter(tab => { const at = tab.getBoundingClientRect(); return at.left < left || at.right > right })
      .map(tab => tab.textContent)
  }))
  expect(hidden).toEqual([])
  // On one line, too.
  for (const list of await lists.all()) expect((await box(list)).height).toBeLessThan(50)
})

test('the bar for selected issues needs one line', async ({ page, openDemo }) => {
  await openDemo()
  await issueRow(page, ISSUE.title).click({ modifiers: ['ControlOrMeta'] })
  const bar = page.locator('[data-tour="bulk-actions"]')
  await expect(bar).toBeVisible()
  expect((await box(bar)).height).toBeLessThan(50)
})

test('a failed start says in words what is wrong', async ({ page, openDemo }) => {
  await openDemo({ scenario: 'connect-error' })
  await expect(page.getByRole('heading', { name: 'Could not open harbor' })).toBeVisible()
  await expect(page.getByText(/database is not running/)).toHaveCount(1)
  await expect(page.getByText('server_not_running:3307')).toBeHidden()
  await page.getByText('Technical details').click()
  await expect(page.getByText('server_not_running:3307')).toBeVisible()
  await page.getByRole('button', { name: 'Choose', exact: true }).click()
  await expect(page.getByRole('button', { name: '+ Add project…' })).toBeVisible()
})

// Windows draws a scrollbar with arrows for a single pixel; other systems hide the fault.
test('rows that scroll sideways never scroll up and down', async ({ page, openDemo }) => {
  await openDemo({ issues: 20 })
  await issueRow(page, ISSUE.title).click()
  const faults = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[role=tablist], nav, [data-scroll-row]')]
    .filter(row => row.clientHeight > 0 && row.clientHeight < 80 && getComputedStyle(row).overflowX === 'auto')
    .filter(row => getComputedStyle(row).overflowY !== 'hidden')
    .map(row => row.getAttribute('aria-label') ?? row.textContent))
  for (const view of ['All', 'Health', 'OpenSpec', 'Gas City']) {
    await openView(page, view)
    await expect(page.locator('[role=tablist], [data-scroll-row]').first()).toBeVisible()
    expect(await faults(), view).toEqual([])
  }
})

test('a tab row that is too narrow keeps its tabs whole and reachable', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Health')
  await page.setViewportSize({ width: 360, height: 700 })
  const tabs = page.getByRole('tablist').first()
  expect(await tabs.evaluate(row => row.scrollWidth > row.clientWidth)).toBe(true)
  const last = tabs.getByRole('tab').last()
  await last.focus()
  const [row, tab] = [await box(tabs), await box(last)]
  expect(tab.x + tab.width).toBeLessThanOrEqual(row.x + row.width + 1)
})

// 731 px is what a page sees in a window of 1280 px at a zoom of 175 %.
for (const width of [720, 731]) {
  test.describe(`at a width of ${width} px`, () => {
    test.use({ viewport: { width, height: 560 } })

    const list = (page: Page) => page.getByRole('region', { name: 'Issues' })
    const back = (page: Page) => page.getByRole('button', { name: 'Back to the list' })
    const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

    for (const view of ['All', 'Focus', 'Ready']) {
      test(`${view} shows its list, then the issue in its place`, async ({ page, openDemo }) => {
        await openDemo()
        await openView(page, view)
        await expect(list(page)).toBeVisible()
        expect((await box(list(page))).width).toBe(width)
        const row = page.locator('[data-issue-row]').first()
        const id = await row.getAttribute('data-issue-row')
        await row.click()
        await expect(list(page)).toBeHidden()
        await expect(workspaceTabs(page)).toBeVisible()
        await expect(workspaceTabs(page).locator('[title]')).toHaveAttribute('aria-current', 'true')
        expect(await overflow(page)).toBeLessThanOrEqual(0)
        await back(page).click()
        await expect(list(page)).toBeVisible()
        await expect(back(page)).toBeHidden()
        await expect(page.locator(`[data-issue-row="${id}"]`).first()).toBeFocused()
      })
    }

    test('the way back keeps the filter, the selection and the place in the list', async ({ page, openDemo }) => {
      await openDemo({ issues: 500 })
      await page.locator('#filter-search').fill('a')
      const rows = page.locator('[data-issue-row]')
      const viewport = list(page).locator('.overflow-y-auto').filter({ has: rows })
      const scroller = () => viewport.evaluate(element => element.scrollTop)
      await rows.nth(1).click({ modifiers: ['Control'] })
      await rows.nth(1).hover()
      await page.mouse.wheel(0, 2000)
      await expect.poll(scroller).toBeGreaterThan(1500)
      const id = await viewport.evaluate(element => {
        const { x, y, width, height } = element.getBoundingClientRect()
        return document.elementFromPoint(x + width / 2, y + height / 2)?.closest('[data-issue-row]')?.getAttribute('data-issue-row')
      })
      expect(id).toBeTruthy()
      const before = await scroller()
      await page.locator(`[data-issue-row="${id}"]`).click()
      await expect(list(page)).toBeHidden()
      await page.keyboard.press('Backspace')
      await expect(list(page)).toBeVisible()
      await expect(page.locator(`[data-issue-row="${id}"]`)).toBeFocused()
      expect(await scroller()).toBe(before)
      await expect(page.locator('#filter-search')).toHaveValue('a')
      await expect(page.getByText(/^1 selected/)).toBeVisible()
    })
  })
}

test.describe('in a narrow window', () => {
  test.use({ viewport: { width: 720, height: 560 } })
  const list = (page: Page) => page.getByRole('region', { name: 'Issues' })
  const tabs = (page: Page) => page.getByRole('region', { name: 'Open tabs' })

  test('the palette shows the issue, and the tabs of the navigation and the search the list', async ({ page, openDemo }) => {
    await openDemo()
    await expect(issueRow(page, ISSUE.title)).toBeVisible()
    await page.keyboard.press('ControlOrMeta+k')
    const palette = page.getByRole('dialog', { name: 'Command palette' })
    await palette.getByRole('combobox').fill(ISSUE.id)
    await palette.getByRole('option').filter({ hasText: ISSUE.title }).first().click()
    await expect(tabs(page).getByRole('heading', { name: ISSUE.title })).toBeVisible()
    await expect(list(page)).toBeHidden()
    // The same issue again, now from the list.
    await openView(page, 'All')
    await expect(list(page)).toBeVisible()
    await issueRow(page, ISSUE.title).click()
    await expect(list(page)).toBeHidden()
    await page.keyboard.press('/')
    await expect(page.locator('#filter-search')).toBeFocused()
    await expect(list(page)).toBeVisible()
  })

  test('the arrow keys highlight in the list, and walk from issue to issue in an open one', async ({ page, openDemo }) => {
    await openDemo()
    await expect(page.locator('[data-issue-row]').first()).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await expect(list(page)).toBeVisible()
    await page.keyboard.press('Enter')
    await expect(list(page)).toBeHidden()
    const first = await workspaceTabs(page).last().textContent()
    await page.keyboard.press('ArrowDown')
    await expect(workspaceTabs(page).filter({ hasNotText: first! }).locator('[title]')).toHaveAttribute('aria-current', 'true')
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(list(page)).toBeVisible()
  })

  test('Back accepts a click immediately after opening a preview', async ({ page, openDemo }) => {
    await openDemo()
    await issueRow(page, ISSUE.title).click()
    // A real click at the button without waiting for an overlay to disappear.
    const { x, y, width, height } = await box(page.getByRole('button', { name: 'Back to the list' }))
    await page.mouse.click(x + width / 2, y + height / 2)
    await expect(list(page)).toBeVisible()
  })

  test('a double click opens the issue in its own tab and presses nothing in it', async ({ page, openDemo }) => {
    await openDemo()
    const rows = page.locator('[data-issue-row]')
    // The second time every issue is loaded, so its controls are under the pointer at once.
    for (const round of [1, 2]) {
      for (const index of [0, 2, 4]) {
        const id = await rows.nth(index).getAttribute('data-issue-row')
        await rows.nth(index).dblclick()
        await expect(tabs(page)).toBeVisible()
        const tab = workspaceTabs(page).locator('[aria-current=true]')
        await expect(tab).toHaveAttribute('title', new RegExp(id!))
        await expect(tab, `round ${round}`).not.toHaveClass(/italic/)
        if (index === 4) await expect(workspaceTabs(page)).toHaveCount(3)
        await page.getByRole('button', { name: 'Back to the list' }).click()
      }
    }
    expect(await page.evaluate(() => window.__DEMO__!.calls.filter(call => /update|close|claim|assign/.test(call.command)))).toEqual([])
  })

  test('issues and documents open from other views', async ({ page, openDemo }) => {
    await openDemo()
    await openView(page, 'Progress')
    await page.locator('[data-tour="progress-next"] li').getByRole('button').first().click()
    await expect(tabs(page)).toBeVisible()
    await expect(list(page)).toBeHidden()

    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: /add-berth-reservations/ }).first().click()
    await tabs(page).getByRole('button', { name: 'proposal.md', exact: true }).click()
    await expect(tabs(page).getByText('add-berth-reservations/proposal.md').first()).toBeVisible()
    await expect(list(page)).toBeHidden()
  })

  test('a notification opens the issue', async ({ page, openDemo }) => {
    await openDemo({ finished: 'single' })
    await openView(page, 'Memory')
    await page.locator('[data-toast]').getByRole('button', { name: 'Open' }).click({ timeout: 20_000 })
    await expect(tabs(page).getByRole('heading', { name: 'Show the berth number in the reservation email' })).toBeVisible()
    await expect(list(page)).toBeHidden()
  })

  test('the way back finds the row of an issue that was not opened from the list', async ({ page, openDemo }) => {
    await openDemo({ issues: 500 })
    await expect(page.locator('[data-issue-row]').first()).toBeVisible()
    const shown = await page.locator('[data-issue-row]').evaluateAll(all => all.map(row => row.getAttribute('data-issue-row')))
    const far = await page.evaluate(seen => [...window.__DEMO__!.project.tasks.values()].filter(task => task.status === 'open' && !seen.includes(task.id)).pop()!.id, shown)
    await page.keyboard.press('Control+k')
    await typeText(page, far)
    await page.getByRole('dialog').getByRole('option').filter({ hasText: far }).first().click()
    await expect(tabs(page)).toBeVisible()
    await page.getByRole('button', { name: 'Back to the list' }).click()
    await expect(page.locator(`[data-issue-row="${far}"]`)).toBeFocused()
    await expect(page.locator(`[data-issue-row="${far}"]`)).toBeInViewport()
  })

  test('Page Down scrolls an issue and a document right after they open', async ({ page, openDemo }) => {
    await openDemo()
    await issueRow(page, ISSUE.title).click()
    const panel = page.getByRole('tabpanel', { name: 'Details' })
    await expect(panel).toBeFocused()
    await page.keyboard.press('PageDown')
    await expect.poll(() => panel.evaluate(element => element.scrollTop)).toBeGreaterThan(0)

    await page.setViewportSize({ width: 1280, height: 400 })
    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: /add-berth-reservations/ }).first().click()
    await tabs(page).getByRole('button', { name: 'proposal.md', exact: true }).click()
    const document_ = tabs(page).locator('[data-scroller]')
    await document_.getByRole('paragraph').first().click()
    await page.keyboard.press('PageDown')
    await expect.poll(() => document_.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  })

  test('another width keeps the open issue and a comment that is not sent', async ({ page, openDemo }) => {
    await openDemo()
    await issueRow(page, ISSUE.title).click()
    const comment = page.getByRole('textbox', { name: 'Add a comment' })
    await comment.fill('Half a sentence')
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(list(page)).toBeVisible()
    await expect(comment).toHaveValue('Half a sentence')
    await page.setViewportSize({ width: 720, height: 560 })
    await expect(list(page)).toBeHidden()
    await expect(comment).toHaveValue('Half a sentence')
    await page.getByRole('button', { name: 'Back to the list' }).click()
    await issueRow(page, ISSUE.title).click()
    await expect(comment).toHaveValue('Half a sentence')
  })

  test('nothing of an open dependency graph shows through the list', async ({ page, openDemo }) => {
    await openDemo()
    await issueRow(page, ISSUE.title).click()
    await openTab(page, 'Dependencies')
    const warnings: string[] = []
    page.on('console', message => {
      if (/ResizeObserver loop|React Flow.*width and.*height/i.test(message.text())) warnings.push(message.text())
    })
    page.on('pageerror', error => {
      if (/ResizeObserver loop/.test(error.message)) warnings.push(error.message)
    })
    await page.getByRole('button', { name: 'Show as graph' }).click()
    const card = page.locator('.react-flow__node').first()
    await expect(card).toBeVisible()
    await page.getByRole('button', { name: 'Back to the list' }).click()
    await expect(card).toBeHidden()
    await issueRow(page, ISSUE.title).click()
    await expect(card).toBeVisible()
    expect(warnings).toEqual([])
  })

  for (const theme of ['dark', 'oled', 'light', 'cream']) {
    test(`the list and an open issue are readable in the theme ${theme}`, async ({ page, openDemo }) => {
      await openDemo({ theme })
      await expect(page.locator('[data-issue-row]').first()).toBeVisible()
      expect(await accessibilityProblems(page, '[aria-label="Issues"]')).toEqual([])
      await issueRow(page, ISSUE.title).click()
      await expect(page.getByRole('button', { name: 'Back to the list' })).toBeVisible()
      await expect(tabs(page).getByRole('heading', { name: ISSUE.title })).toBeVisible()
      const contrast = await auditRegionContrast(page, '[aria-label="Open tabs"]')
      expect(contrast.checked).toBeGreaterThan(10)
      expect(contrast.failures).toEqual([])
    })
  }
})

for (const theme of ['dark', 'oled', 'light', 'cream'] as const) {
  test(`the navigation of a phone is readable and accessible in ${theme}`, async ({ page, openDemo }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openDemo({ theme })
    await expect(page.getByRole('navigation', { name: 'Mobile views' }).getByRole('button', { name: /^Needs you, \d+ items/ })).toBeVisible()
    expect(await accessibilityProblems(page, '[data-mobile-nav]')).toEqual([])
  })
}

test('the sidebar can be opened in a compact window, which leaves the choice for wide windows alone', async ({ page, openDemo }) => {
  await openDemo()
  const [expand, collapse] = ['Expand sidebar', 'Collapse sidebar'].map(name => page.getByRole('button', { name }))
  await expect(collapse).toBeVisible()
  await page.setViewportSize({ width: 900, height: 800 })
  await expand.click()
  await expect(collapse).toBeVisible()
  await collapse.click()
  await expect(expand).toBeVisible()

  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(collapse).toBeVisible()
  await collapse.click()
  await expect(expand).toBeVisible()
})
