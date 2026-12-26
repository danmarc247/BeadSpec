import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, mainNav, openView, test } from './demo'

/**
 * Not a test: `bunx playwright test --config playwright.measure.config.ts` opens every view at 1280 and
 * 720 pixels and writes to build/alignment/ (or MEASURE_DIR) one picture of each and `edges.json`:
 * - `edges`: for each pane, how far from its left side the header, the toolbar and the content start
 * - `heights`: the heights of its controls, and `mixedRows`: rows with controls of different heights
 * - `gaps`: distances between neighbouring controls in one row
 */
const OUTPUT_DIR = process.env.MEASURE_DIR ?? 'build/alignment'
const THEME = process.env.SCREENSHOT_THEME ?? 'oled'

export interface Edge { part: 'header' | 'toolbar' | 'content'; left: number; sample: string }
export interface Pane {
  name: string
  width: number
  edges: Edge[]
  heights: Record<string, number>
  mixedRows: string[]
  gaps: Record<string, number>
}

/** Runs in the page. */
function measurePanes(rootSelector: string): Pane[] {
  const root = document.querySelector(rootSelector)!
  const isShown = (element: Element) => {
    const box = element.getBoundingClientRect()
    return box.width > 1 && box.height > 1 && box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight
      && element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !element.closest('.sr-only, [inert]')
  }
  const childrenOf = (element: Element) => [...element.children].filter(isShown)

  /** Columns that fill the height stand next to each other: a list and what is open. */
  const split = (element: Element): Element[] => {
    const box = element.getBoundingClientRect()
    if (box.height < 300) return [element]
    const children = childrenOf(element)
    const columns = children.filter(child => {
      const own = child.getBoundingClientRect()
      return own.width > 150 && own.width < box.width - 100 && own.height > box.height * 0.8
    })
    if (columns.length > 1) return columns.flatMap(split)
    const parts = children.map(split)
    return parts.some(part => part.length > 1) ? parts.flat() : [element]
  }

  const CONTROLS = 'button, input:not([type=checkbox]):not([type=radio]), select, textarea, [role=combobox], [role=tab]'
  const isFilled = (element: Element) => {
    const style = getComputedStyle(element)
    const clear = (colour: string) => colour === 'transparent' || /[,/] ?0\)$/.test(colour)
    return !clear(style.backgroundColor) || (parseFloat(style.borderLeftWidth) > 0 && !clear(style.borderLeftColor))
  }

  return split(root).map(pane => {
    const left = pane.getBoundingClientRect().left
    interface Mark { left: number; top: number; bottom: number; text: string; element: Element }
    const marks: Mark[] = []
    const add = (box: DOMRect, element: Element, text: string) => {
      if (box.width > 0 && box.height > 0 && box.top < innerHeight && box.right > left) marks.push({ left: box.left - left, top: box.top, bottom: box.bottom, text: text.trim().slice(0, 40), element })
    }
    for (const element of pane.querySelectorAll('*')) {
      if (!isShown(element)) continue
      if (element.matches(CONTROLS) && isFilled(element)) add(element.getBoundingClientRect(), element, element.getAttribute('aria-label') ?? element.textContent ?? '')
      else if (element.matches('svg') && !element.closest('.react-flow')) add(element.getBoundingClientRect(), element, 'icon')
      for (const node of element.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim() || element.closest('.react-flow')) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        add(range.getClientRects()[0] ?? new DOMRect(), element, node.textContent)
      }
    }

    // The first thing on each line.
    const lines: Mark[] = []
    for (const mark of marks.sort((a, b) => a.top - b.top)) {
      const line = lines.find(other => mark.top < other.bottom - 2 && mark.bottom > other.top + 2)
      if (!line) lines.push({ ...mark })
      else if (mark.left < line.left) Object.assign(line, mark, { top: line.top, bottom: Math.max(line.bottom, mark.bottom) })
    }
    const partOf = (element: Element): Edge['part'] =>
      element.closest('[data-tour="view-filters"], [data-slot=toolbar], [role=tablist], search') || element.closest('div')?.querySelector(':scope > #filter-search') ? 'toolbar'
        : element.closest('header, h1, h2') ? 'header' : 'content'
    const edges: Edge[] = lines.map(line => ({ part: partOf(line.element), left: Math.round(line.left * 2) / 2, sample: line.text }))

    const controls = [...pane.querySelectorAll(CONTROLS)].filter(isShown).map(element => ({ element, box: element.getBoundingClientRect(), name: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 24) }))
    const outer = controls.filter(({ element }) => !controls.some(other => other.element !== element && other.element.contains(element)) && !element.closest('.react-flow'))
    const count = (values: number[]) => {
      const found: Record<string, number> = {}
      for (const value of values) found[Math.round(value * 2) / 2] = (found[Math.round(value * 2) / 2] ?? 0) + 1
      return found
    }
    const mixedRows: string[] = []
    const gaps: number[] = []
    for (const parent of new Set(outer.map(({ element }) => element.parentElement!))) {
      const row = outer.filter(({ element }) => element.parentElement === parent).sort((a, b) => a.box.left - b.box.left)
      const line = row.filter(({ box }) => box.top < row[0].box.bottom && box.bottom > row[0].box.top)
      if (line.length < 2) continue
      line.slice(1).forEach(({ box }, i) => { if (box.left >= line[i].box.right) gaps.push(box.left - line[i].box.right) })
      if (Math.max(...line.map(({ box }) => box.height)) - Math.min(...line.map(({ box }) => box.height)) > 1) {
        mixedRows.push(line.map(({ name, box }) => `${name || 'field'} ${Math.round(box.height * 2) / 2}`).join(' | '))
      }
    }
    return {
      name: pane.getAttribute('aria-label') ?? pane.getAttribute('data-tour') ?? pane.querySelector('h1, h2, h3')?.textContent?.slice(0, 40) ?? pane.tagName.toLowerCase(),
      width: Math.round(pane.getBoundingClientRect().width), edges, heights: count(outer.map(({ box }) => box.height)), mixedRows, gaps: count(gaps),
    }
  })
}

const WORK_AREA = '[data-measure]'

/** Marks what is below the bar with the views. */
const markWorkArea = (page: Page) => page.evaluate(() => {
  document.querySelector('[data-measure]')?.removeAttribute('data-measure')
  const main = document.querySelector('main')
  if (main && main.getBoundingClientRect().height >= innerHeight / 2) {
    main.setAttribute('data-measure', '')
    return
  }
  let part: Element | null = document.querySelector('nav[aria-label="Main views"]')
  while (part && (!part.nextElementSibling || part.nextElementSibling.getBoundingClientRect().height < innerHeight / 2)) part = part.parentElement
  ;(part?.nextElementSibling ?? document.body).setAttribute('data-measure', '')
})

for (const width of [1280, 720]) {
  test(`edges at ${width} pixels`, async ({ page, openDemo }) => {
    test.setTimeout(600_000)
    mkdirSync(OUTPUT_DIR, { recursive: true })
    await page.setViewportSize({ width, height: 800 })
    await openDemo({ theme: THEME, tracker: 'linear' })
    await expect(issueRow(page, ISSUE.title)).toBeVisible()
    const result: Record<string, Pane[]> = {}

    const measure = async (name: string, root = WORK_AREA) => {
      await page.waitForTimeout(700) // Until the data and the movements are there.
      if (root === WORK_AREA) await markWorkArea(page)
      result[name] = await page.evaluate(measurePanes, root)
      await page.screenshot({ path: join(OUTPUT_DIR, `${width}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`) })
    }
    const eachTab = async (view: string) => {
      const list = page.locator(`${WORK_AREA} [role=tablist]`).first()
      for (const tab of await list.getByRole('tab').all()) {
        await tab.click()
        await measure(`${view}: ${(await tab.innerText()).split('\n')[0]}`)
      }
    }

    const views = await mainNav(page).getByRole('button').evaluateAll(all => all.map(button => button.getAttribute('data-tour-item') ?? ''))
    for (const id of views) {
      const button = mainNav(page).locator(`[data-tour-item="${id}"]`)
      const label = (await button.innerText()).split('\n')[0]
      await button.click()
      await measure(label)
      if (id === 'health' || id === 'gascity') await eachTab(label)
    }

    await openView(page, 'All')
    await issueRow(page, ISSUE.title).click()
    await eachTab('Issue')

    await openView(page, 'OpenSpec')
    await page.getByRole('button', { name: /^Review / }).first().click()
    await measure('OpenSpec change')

    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const pages = page.getByRole('dialog').getByRole('navigation', { name: 'Settings pages' }).getByRole('button')
    await expect(pages.first()).toBeVisible()
    for (const entry of await pages.all()) {
      await entry.click()
      await measure(`Settings: ${await entry.innerText()}`, '[role=dialog]')
    }
    writeFileSync(join(OUTPUT_DIR, `edges-${width}.json`), JSON.stringify(result, null, 1))
  })
}
