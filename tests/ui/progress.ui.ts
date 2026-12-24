import type { Page } from '@playwright/test'
import { THEMES, expect, openView, test, workspaceTabs } from './demo'

/** Computes WCAG 2.1 contrast ratio between a control's foreground color and its effective background. */
async function measureContrast(locator: ReturnType<Page['locator']>): Promise<number> {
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

for (const theme of THEMES) {
  test.describe(`Progress Dashboard (${theme} theme)`, () => {
    test('shows overall completion, Waterline, Live Active-Work spotlight with >= 4.5:1 contrast, and drill-down navigation', async ({
      page,
      openDemo,
    }) => {
      await openDemo({ theme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await openView(page, 'Progress')

      const main = page.locator('[data-tour="progress-main"]')
      await expect(main).toBeVisible()

      // Hero overall completion & Waterline
      const overall = page.locator('[data-tour="progress-overall"]')
      await expect(overall).toContainText('45%')
      await expect(overall).toContainText('35 of 77 items done')

      // What is worked on now stands out by its outline and heading, not by a colour of its own
      const spotlight = page.locator('[data-tour="progress-active"]')
      await expect(spotlight).toBeVisible()
      await expect(spotlight).toContainText('Working on now')
      await expect(spotlight.getByRole('heading', { name: 'Working on now' })).toBeInViewport()
      await expect(spotlight).toContainText('Berth reservations')
      await expect(spotlight).toContainText('Reject overlapping reservations at write time')

      // WCAG >= 4.5:1 contrast on active badge and active text in both light & dark themes
      const badge = spotlight.getByRole('heading', { name: 'Working on now' })
      expect(await measureContrast(badge)).toBeGreaterThanOrEqual(4.5)
      const activeHeading = spotlight.getByRole('heading', { name: 'Plans', exact: true })
      expect(await measureContrast(activeHeading)).toBeGreaterThanOrEqual(4.5)

      // Toggle Live Mode directly from the spotlight strip and verify live indicator
      const turnOnLive = spotlight.getByRole('button', { name: 'Turn on live updates' })
      await turnOnLive.click()
      const liveStatus = spotlight.getByRole('status')
      await expect(liveStatus).toContainText(/Live · every 5s/)
      expect(await measureContrast(liveStatus)).toBeGreaterThanOrEqual(4.5)

      // Plain manager wording checks (Closed, Needs a decision, Stuck, Can start next; never archived/agreed/approved in headings)
      await expect(page.locator('[data-tour="progress-decisions"]')).toContainText('Needs a decision')
      await expect(page.locator('[data-tour="progress-stuck"]')).toContainText('Stuck for another reason')
      await expect(page.locator('[data-tour="progress-next"]')).toContainText('Can start next')
      await expect(page.locator('[data-tour="progress-closed"]')).toContainText('Closed since yesterday')
      await expect(page.locator('[data-tour="progress-other"]')).toContainText('Work outside plans')

      // Expand "Holds up 5 items" in place
      const holdsBtn = page.getByRole('button', { name: /Holds up 5 items/ })
      await holdsBtn.click()
      await expect(holdsBtn).toHaveAttribute('aria-expanded', 'true')
      await expect(page.getByRole('button', { name: 'Storage layout for old positions' })).toBeVisible()

      // Toggle accessible table view on Trend chart
      await page.getByRole('button', { name: 'Show as table' }).click()
      await expect(page.getByRole('columnheader', { name: 'In total' })).toBeVisible()

      // Open "How this is counted" popover
      await page.getByRole('button', { name: 'How this is counted' }).click()
      await expect(page.getByText('How progress is counted')).toBeVisible()
      await page.keyboard.press('Escape')

      // Click an active bead -> opens it in workspace via useOpenTask
      await spotlight.getByRole('button', { name: /Reject overlapping reservations at write time/ }).click()
      await expect(workspaceTabs(page).first()).toContainText('Reject overlapping reservations')

      // Return to Progress and click an active plan in the spotlight -> opens OpenSpec change
      await openView(page, 'Progress')
      await spotlight.getByRole('button', { name: /^In progress Berth reservations.*61% done/ }).click()
      await expect(page.getByText('add-berth-reservations').first()).toBeVisible()

      // Return to Progress and drill into an OpenSpec plan from the list directly
      await openView(page, 'Progress')
      await page.getByRole('button', { name: 'Open plan Berth reservations in OpenSpec' }).click()
      await expect(page.getByText('add-berth-reservations').first()).toBeVisible()
    })

    test('filters plans, handles empty filter match, and adapts cleanly to 520px width without horizontal overflow', async ({
      page,
      openDemo,
    }) => {
      await openDemo({ theme })
      await openView(page, 'Progress')
      await expect(page.locator('[data-tour="progress-overall"]')).toContainText('45%')

      // Search filter
      const search = page.getByRole('textbox', { name: 'Search plans and groups' })
      await search.fill('Database')
      await expect(page.locator('[data-tour="progress-plans"]')).toContainText('Database upgrade')
      await expect(page.locator('[data-tour="progress-filters"]')).toContainText('1 of 8 plans and groups')

      // Empty filter match + Clear all
      await search.fill('nonexistent-xyz')
      await expect(page.getByText('Nothing matches these filters')).toBeVisible()
      await page.locator('[data-tour="progress-main"]').getByRole('button', { name: 'Clear all', exact: true }).first().click()
      await expect(page.locator('[data-tour="progress-filters"]')).toContainText('8 plans and groups')

      // Narrow 520px viewport: no horizontal scrolling
      await page.setViewportSize({ width: 520, height: 800 })
      const overflow = await page.locator('[data-tour="progress-main"]').evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }))
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1)
    })
  })
}

test('the period changes the figures, the chart and the closed plans', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'Progress')
  const trend = page.locator('[data-tour="progress-trend"]')
  const closed = page.locator('[data-tour="progress-closed"]')
  const period = page.getByRole('group', { name: 'Movement period' })
  await expect(period.getByRole('button', { name: '24 hours' })).toHaveAttribute('aria-pressed', 'true')
  await expect(trend).toContainText('per active hour')
  await expect(page.locator('[data-tour="progress-forecast"]')).toContainText(/About \d+ to \d+ active hours of work left/)

  for (const [name, span, heading] of [
    ['1 hour', 'hour', /Closed (today|since yesterday)/],
    ['6 hours', '6 hours', 'Closed'],
    ['24 hours', '24 hours', 'Closed since yesterday'],
    ['7 days', '7 days', 'Closed in the last 7 days'],
    ['30 days', '30 days', 'Closed in the last 30 days'],
  ] as const) {
    await period.getByRole('button', { name, exact: true }).click()
    await expect(trend).toContainText(`Shaded: last ${span}`)
    await expect(trend).toContainText(/[1-9]\d* finished in/)
    await expect(closed).toContainText(heading)
    // Labels on the time axis stay apart.
    const labels = await trend.locator('svg text').evaluateAll(all => all
      .map(label => label.getBoundingClientRect())
      .filter((rect, _, rects) => rect.top > Math.max(...rects.map(other => other.top)) - 4)
      .sort((a, b) => a.left - b.left)
      .map(({ left, right }) => ({ left, right })))
    expect(labels.length).toBeGreaterThan(2)
    for (let i = 1; i < labels.length; i++) expect(labels[i].left).toBeGreaterThan(labels[i - 1].right)
  }
})

test.describe('Progress Dashboard states', () => {
  test('renders partial error without overall percentage, all-done, first-day, big project, and empty states', async ({
    page,
    openDemo,
  }) => {
    // Beads error -> partial banner, NO overall percentage
    await openDemo({ progress: 'beads-error' })
    await openView(page, 'Progress')
    await expect(page.getByRole('alert')).toContainText('The tracked items could not be loaded')
    await expect(page.locator('[data-tour="progress-overall"]')).toContainText('No overall figure right now')

    // All done -> 100%, Nothing is stuck
    await openDemo({ progress: 'all-done' })
    await openView(page, 'Progress')
    await expect(page.locator('[data-tour="progress-overall"]')).toContainText('100%')
    await expect(page.locator('[data-tour="progress-stuck"]')).toContainText('Nothing is stuck')

    // First day -> no trend
    await openDemo({ progress: 'first-day' })
    await openView(page, 'Progress')
    await expect(page.locator('[data-tour="progress-overall"]')).toContainText(
      'Planned in the last 24 hours. The trend starts with the first finished item.',
    )
    await expect(page.locator('[data-tour="progress-trend"]')).toHaveCount(0)

    // Big project (200 plans) -> "Show all 200" button
    await openDemo({ progress: 'big' })
    await openView(page, 'Progress')
    await expect(page.getByRole('button', { name: 'Show all 200' })).toBeVisible()

    // Empty project -> "Nothing to track yet"
    await openDemo({ scenario: 'empty' })
    await openView(page, 'Progress')
    await expect(page.getByText('Nothing to track yet')).toBeVisible()
  })
})
