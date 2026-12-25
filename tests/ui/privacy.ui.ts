import type { Page } from '@playwright/test'
import { FIRST_LOOK_MS, LOOK_EVERY_MS } from '../../src/components/tools/UpdateWatcher'
import { ISSUE, expect, issueRow, openView, test } from './demo'

/** Backend calls that contact another computer. `openDemo` also fails when the page itself makes such a request. */
const outsideCalls = (page: Page) => page.evaluate(() => window.__DEMO__!.calls
  .filter(({ command, args }) => args.check === 'daily' || args.check === 'now' || [
    'download_app_update', 'run_tool_action',
    'get_pack_catalogue', 'read_pack_contents', 'apply_pack_change', 'change_pack_registry',
    'submit_pack_publish', 'get_registry_account', 'get_publish_request',
    'read_remote_city', 'pause_remote_city', 'access_remote_city', 'clone_city_rig',
    'run_chat_action', 'run_cli_command',
    'list_linked_pull_requests', 'get_pull_request_diff',
    'inspect_tracker_connection', 'read_tracker_issues', 'plugin:opener|open_url',
  ].includes(command))
  .map(({ command }) => command))

test('with the usual settings the app contacts no other computer', async ({ page, openDemo }) => {
  await page.clock.install()
  await openDemo()
  await issueRow(page, ISSUE.title).click()
  for (const view of ['Needs you', 'Focus', 'Ready', 'Board', 'Progress', 'Health', 'Activity', 'OpenSpec', 'Gas City', 'Code flows', 'Memory', 'All']) {
    await openView(page, view)
    await expect(page.locator('main [aria-busy=true]')).toHaveCount(0)
  }
  // Past the first look for new versions, and several of the later ones.
  await page.clock.runFor(FIRST_LOOK_MS + 3 * LOOK_EVERY_MS)

  await page.getByRole('button', { name: 'Settings' }).click()
  const pages = page.getByRole('navigation', { name: 'Settings pages' }).getByRole('button')
  expect(await pages.count()).toBeGreaterThan(8)
  for (const entry of await pages.all()) await entry.click()
  expect(await outsideCalls(page)).toEqual([])

  // The check can fail: this button does contact the lists of versions.
  await pages.filter({ hasText: 'Tools & Updates' }).click()
  await page.getByRole('button', { name: 'Check for updates' }).click()
  await expect.poll(() => outsideCalls(page)).toEqual(expect.arrayContaining(['inspect_tools', 'check_app_release']))
})

test('the help says what BeadSpec+ sends', async ({ page, openDemo }) => {
  await openDemo()
  await expect(issueRow(page, ISSUE.title)).toBeVisible()
  await page.keyboard.press('F1')
  const help = page.getByRole('complementary', { name: 'Help' })
  await help.getByRole('button', { name: 'All topics' }).click()
  await help.getByRole('searchbox', { name: 'Search the help' }).fill('telemetry')
  await help.getByRole('button', { name: /^Privacy: what BeadSpec\+ sends/ }).click()
  await expect(help.getByRole('heading', { level: 2, name: 'Privacy: what BeadSpec+ sends' })).toBeFocused()
  await expect(help.getByText('BeadSpec+ sends no usage statistics')).toBeVisible()
})
