import { createRequire } from 'node:module'
import type { Page } from '@playwright/test'
import type { AxeResults } from 'axe-core'

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')

/** Waits until the page has stopped changing: nothing loads, fades or moves any more. */
async function settled(page: Page) {
  await page.evaluate(async () => {
    const isMoving = () => document.getAnimations().some(({ effect, playState }) =>
      playState === 'running' && effect?.getComputedTiming().endTime !== Infinity)
    let changed = performance.now()
    const observer = new MutationObserver(() => { changed = performance.now() })
    observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true })
    // A view that is updated all the time, such as a running clock, is checked as it is after a while.
    const end = performance.now() + 3000
    while (performance.now() < end && (isMoving() || performance.now() - changed < 150)) await new Promise(requestAnimationFrame)
    observer.disconnect()
  })
}

/** WCAG A and AA problems inside one part of the page, or in all of it. */
export async function accessibilityProblems(page: Page, selector = 'html', only?: string[]) {
  await settled(page)
  if (!await page.evaluate(() => 'axe' in window)) await page.addScriptTag({ path: AXE })
  return page.evaluate(async ({ root, runOnly }) => {
    const { axe } = window as unknown as { axe: { run: (context: string, options: object) => Promise<AxeResults> } }
    // The frame of an introduction holds the app itself, whose views have their own checks.
    const { violations } = await axe.run(root, { runOnly, iframes: false, resultTypes: ['violations'] })
    return violations.flatMap(({ id, nodes }) => nodes.map(({ target, html, any, all, none }) =>
      ({ rule: id, problem: [...any, ...all, ...none][0]?.message ?? '', element: target.join(' '), html: html.slice(0, 160) })))
  }, { root: selector, runOnly: only ?? ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })
}

/**
 * The problems of the page in the dark and in the light theme. The page must have been opened
 * with the theme of the system. Only the colours differ, so the second run checks only these.
 */
export async function problemsInBothThemes(page: Page) {
  await page.emulateMedia({ colorScheme: 'dark' })
  const dark = await accessibilityProblems(page)
  await page.emulateMedia({ colorScheme: 'light' })
  const light = await accessibilityProblems(page, 'html', ['color-contrast', 'link-in-text-block'])
  await page.emulateMedia({ colorScheme: 'dark' })
  return [...dark.map(problem => ({ theme: 'dark', ...problem })), ...light.map(problem => ({ theme: 'light', ...problem }))]
}
