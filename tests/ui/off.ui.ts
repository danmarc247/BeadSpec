import type { Page } from '@playwright/test'
import { commandsOf, type Part } from '../../src/test/commandParts'
import { ISSUE, expect, issueRow, openView, test } from './demo'

/** The issue tracker, agent environments and past sessions start switched off. The others are switched off here. */
const ALWAYS_OFF: readonly Part[] = ['tracker', 'environments', 'sessions']

/** What the interface says of a part, in places where nobody wrote it into an issue. */
const TRACES: Partial<Record<Part, readonly string[]>> = {
  openspec: ['OpenSpec'],
  gascity: ['Gas City', 'Agent teams'],
  git: ['Code flows', 'GitNexus', 'Code changes', 'Impact'],
  ruflo: ['Memory', 'Sessions', 'Reviews'],
}

async function switchOff(page: Page, parts: readonly Part[]) {
  await page.addInitScript(off => {
    localStorage.setItem('beadspec:module-settings', JSON.stringify({
      enableOpenSpec: !off.includes('openspec'), enableGasCity: !off.includes('gascity'), enableGitCodeViews: !off.includes('git'),
      preset: 'custom', role: 'developer', hidden: [],
    }))
  }, parts)
}

/** Opens every tab of a bar, in the order of the bar, and returns the names of all tabs that were seen. */
async function openAll(page: Page, bar: string): Promise<string[]> {
  const names: string[] = []
  for (const key of await page.locator(bar).evaluateAll(tabs => tabs.map(tab => tab.getAttribute('data-tab')))) {
    const tab = page.locator(`[data-tab="${key}"]`).first()
    // Without the number of items.
    names.push((await tab.innerText()).replace(/\s*\(?\d+\)?$/, ''))
    await tab.click()
    await expect(page.locator('main [aria-busy=true]')).toHaveCount(0)
    if (key === 'view.health') names.push(...await openAll(page, '[data-tab^="health."]'))
  }
  return names
}

for (const parts of [['openspec'], ['gascity'], ['git'], ['ruflo'], ['openspec', 'gascity', 'git', 'ruflo']] as const) {
  test(`with ${parts.join(', ')} off, the whole app shows none of it and asks for none of it`, async ({ page, openDemo }) => {
    await switchOff(page, parts)
    await openDemo(parts.some(part => part === 'ruflo') ? { rufloPart: 'off' } : {})

    await openView(page, 'All')
    await issueRow(page, ISSUE.title).click()
    await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()
    const names = [...await openAll(page, '[data-tour="issue-tab"]'), ...await openAll(page, '[data-tab^="view."]')]
    expect(names).toEqual(expect.arrayContaining(['Dependencies', 'Needs you', 'Progress', 'Checks', 'Formulas']))

    for (const part of parts) for (const trace of TRACES[part] ?? []) expect(names, trace).not.toContain(trace)
    const asked = new Set(await page.evaluate(() => window.__DEMO__!.calls.map(call => call.command)))
    for (const part of [...parts, ...ALWAYS_OFF]) {
      expect(commandsOf(part).filter(command => asked.has(command)), `calls of ${part}`).toEqual([])
    }
  })
}

test('with every part on, the same walk reaches each of them', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'All')
  await issueRow(page, ISSUE.title).click()
  await openAll(page, '[data-tour="issue-tab"]')
  for (const name of ['OpenSpec', 'Gas City', 'Code flows', 'Memory']) await openView(page, name)
  await expect.poll(async () => {
    const asked = new Set(await page.evaluate(() => window.__DEMO__!.calls.map(call => call.command)))
    return (['openspec', 'gascity', 'git', 'ruflo'] as const).filter(part => !commandsOf(part).some(command => asked.has(command)))
  }).toEqual([])
})
