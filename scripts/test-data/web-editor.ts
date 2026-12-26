// Linux smoke test. Run after building the web app with
// node scripts/test-data/web-editor.ts /path/to/beadspec-server
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { accessSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { chromium, expect } from '@playwright/test'
import { createTestData, removeTestData, type TestData } from './create.ts'

// The CLI requires a fixed port with token files. Verify startup before sending a credential.
async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const address = probe.address()
  probe.close()
  await once(probe, 'close')
  assert(address && typeof address !== 'string')
  return address.port
}

async function exercise(url: string, editor: string, reader: string, project: string) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 980 }, serviceWorkers: 'block' })
    page.setDefaultTimeout(30_000)
    const outside: string[] = []
    await page.route(request => request.origin !== url, route => {
      outside.push(route.request().resourceType())
      return route.abort()
    })
    await page.addInitScript(({ origin, token }) => {
      if (location.origin === origin) sessionStorage.setItem('beadspec:companion-token', token)
    }, { origin: url, token: editor })
    if (process.env.BEADSPEC_PHONE_SCREENSHOT) {
      const phone = await browser.newPage({
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: 'block',
      })
      await phone.route(request => request.origin !== url, route => {
        outside.push(route.request().resourceType())
        return route.abort()
      })
      await phone.addInitScript(() => localStorage.setItem('beadspec:theme', 'oled'))
      await phone.goto(url + '/index.html')
      await phone.getByLabel('Session bearer token').fill(editor)
      await phone.getByRole('button', { name: 'Connect', exact: true }).tap()
      await phone.getByRole('button', { name: 'Project: harbor' }).waitFor()
      await phone.getByRole('navigation', { name: 'Mobile views' }).getByRole('button', { name: 'All', exact: true }).tap()
      await phone.locator('[data-theme="oled"]').first().waitFor({ state: 'attached' })
      const berth = phone.locator('[data-issue-row="harbor-9k2"]')
      await berth.waitFor()
      await phone.evaluate(() => document.fonts.ready)
      if (process.env.BEADSPEC_LIST_SCREENSHOT) {
        await phone.screenshot({ path: process.env.BEADSPEC_LIST_SCREENSHOT, animations: 'disabled' })
      }
      await berth.tap()
      const back = phone.getByRole('button', { name: 'Back to the list', exact: true })
      await expect(back).toBeVisible()
      await phone.goBack()
      await expect(back).toHaveCount(0)
      await phone.goForward()
      await expect(back).toBeVisible()
      await phone.getByRole('heading', { name: 'Berth reservations v2', exact: true }).waitFor()
      await expect(phone.locator('[data-tour="issue-tab"]')).toHaveText(['Details', /Dependencies/, 'Activity'])
      if (process.env.BEADSPEC_DETAIL_SCREENSHOT) {
        await phone.screenshot({ path: process.env.BEADSPEC_DETAIL_SCREENSHOT, animations: 'disabled' })
      }
      await back.tap()
      await phone.getByLabel('New issue', { exact: true }).tap()
      const form = phone.getByRole('dialog')
      await form.getByLabel('Title', { exact: true }).fill('Check berth reservations')
      await form.getByLabel('Description', { exact: true }).fill('Warn the clerk if two boats request the same berth.')
      await expect(form.getByRole('region', { name: 'Similar issues' })).toBeVisible()
      await phone.evaluate(() => document.fonts.ready)
      await phone.screenshot({ path: process.env.BEADSPEC_PHONE_SCREENSHOT, animations: 'disabled' })
      await phone.close()
    }
    await page.goto(url + '/index.html')
    await page.getByRole('button', { name: 'Project: harbor' }).waitFor()
    await expect(page.getByTestId('project-permission-pill')).toHaveText('Editor', { timeout: 30_000 })
    await page.goto(url + '/index.html#' + encodeURIComponent(JSON.stringify({ view: 'gascity' })))
    await page.getByRole('heading', { name: 'Gas City · Harbor' }).waitFor()
    await expect(page.getByRole('region', { name: 'Agents', exact: true })).toContainText('pilot')
    if (process.env.BEADSPEC_CITY_SCREENSHOT) {
      await page.locator('[data-theme="oled"]').first().waitFor({ state: 'attached' })
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: process.env.BEADSPEC_CITY_SCREENSHOT, animations: 'disabled' })
    }
    await page.getByRole('button', { name: 'All', exact: true }).first().click()
    // Check lookup through the reader path too. The graph needs typed links in both directions.
    async function lookup(command: string, args: object) {
      const response = await fetch(url + '/api/invoke/' + command, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: { Authorization: 'Bearer ' + reader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectPath: project, ...args }),
      })
      const result = await response.json()
      assert.equal(result.status, 'ok', result.error)
      return result.data
    }
    const parent = 'harbor-9k2'
    const child = 'harbor-9k2.1'
    const results = await lookup('search_tasks', { query: parent })
    assert.equal(results[0].id, parent)
    const matches = await lookup('find_similar_issues', { title: results[0].title })
    assert.equal(matches[0].id, parent)
    const summaries = await lookup('get_task_summaries', { ids: [parent, child, child] })
    assert.equal(summaries.tasks.length, 2)
    for (const [index, id] of [child, parent].entries()) {
      assert(summaries.tasks[index].links.some((link: { id: string, outgoing: boolean }) => link.id === id && link.outgoing === Boolean(index)))
    }
    await page.getByLabel('New issue', { exact: true }).click()
    const dialog = page.getByRole('dialog')
    const title = 'Show tide times on the arrivals board'
    await dialog.getByLabel('Title', { exact: true }).fill(title)
    await dialog.getByLabel('Description', { exact: true }).fill('Show the next high and low tides in local time. Update the board when the harbor office changes its forecast.')
    await dialog.getByLabel('Assignee', { exact: true }).fill('Alex')
    const labels = dialog.getByPlaceholder('Add a label, then Enter')
    await labels.fill('arrivals')
    await labels.press('Enter')
    await dialog.getByRole('button', { name: 'Parent issue: None. Choose' }).click()
    await page.getByLabel('Search tasks to reference').fill('Berth reservations')
    await page.getByRole('button', { name: /harbor-9k2 Berth reservations v2/ }).click()
    await expect(dialog.getByRole('button', { name: /Parent issue: harbor-9k2/ })).toBeVisible()
    const screenshot = process.env.BEADSPEC_EDITOR_SCREENSHOT
    if (screenshot) {
      await page.locator('[data-theme="oled"]').first().waitFor({ state: 'attached' })
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: screenshot, animations: 'disabled' })
    }

    const [response] = await Promise.all([
      page.waitForResponse('**/api/invoke/create_issue'),
      dialog.getByRole('button', { name: 'Create issue' }).click(),
    ])
    const result = await response.json()
    assert.equal(result.status, 'ok', result.error)
    const id: string = result.data
    assert.match(id, /^harbor-[a-zA-Z0-9.-]+$/)
    await dialog.getByRole('button', { name: 'Open it' }).click()
    await page.getByRole('heading', { name: title }).waitFor()
    const priority = page.getByRole('button', { name: /^Priority:/ })
    await priority.click()
    const [change] = await Promise.all([
      page.waitForResponse('**/api/invoke/change_issues'),
      page.getByRole('button', { name: /^Priority 1, high High$/i }).click(),
    ])
    const changed = await change.json()
    assert.equal(changed.status, 'ok', changed.error)
    assert.equal(changed.data[0].outcome.kind, 'changed')
    await expect(priority).toHaveAccessibleName('Priority: P1 High')
    // Replay the original creation with a reader token. It must not create another copy.
    const rejected = await fetch(url + '/api/invoke/create_issue', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { Authorization: 'Bearer ' + reader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectPath: project, issue: response.request().postDataJSON().issue }),
    })
    assert.equal(rejected.status, 400)
    assert.match((await rejected.json()).error, /cannot edit this project/)
    assert.deepEqual(outside, [])
    return { id, title }
  } finally {
    await browser.close()
  }
}

async function run(program: string, dist: string, { project, home, env }: TestData) {
  const port = await freePort()
  const url = 'http://127.0.0.1:' + port
  const reader = join(home, 'reader-token')
  const editor = join(home, 'editor-token')
  const server = spawn(program, [
    '--port', String(port), '--token-file', reader, '--write-token-file', editor,
    '--write-project', project, '--dist', dist,
  ], { env, cwd: home, stdio: ['ignore', 'pipe', 'inherit'], timeout: 180_000 })
  const exit = once(server, 'exit')
  try {
    for await (const line of createInterface({ input: server.stdout })) {
      if (line === 'BeadSpec+ Web Companion server listening on ' + url) {
        return await exercise(url, readFileSync(editor, 'utf8').trim(), readFileSync(reader, 'utf8').trim(), project)
      }
    }
    throw new Error('The editor server did not start.')
  } finally {
    server.kill()
    await exit
  }
}

const program = resolve(process.argv[2] ?? 'src-tauri/target/release/beadspec-server')
const dist = resolve('dist')
accessSync(join(dist, 'index.html'))
execFileSync(program, ['--version'])
const fixture = createTestData()
try {
  writeFileSync(join(fixture.project, 'city.toml'), `[workspace]
name = "Harbor"
provider = "local"
[[agents.list]]
name = "pilot"
[[agents.list]]
name = "dispatcher"
[[rigs]]
name = "arrivals"
[[rigs]]
name = "reservations"
`)
  const { id, title } = await run(program, dist, fixture)
  // Verify persistence independently after stopping the server and dropping its caches.
  const [issue] = JSON.parse(execFileSync('bd', ['show', id, '--json'], {
    cwd: fixture.project, env: fixture.env, encoding: 'utf8', timeout: 30_000,
  }))
  assert.equal(issue.title, title)
  assert.equal(issue.priority, 1)
  assert.equal(issue.assignee, 'Alex')
  assert(issue.labels.includes('arrivals'))
  console.log('Browser creation and triage persisted. Reader creation was denied.')
} finally {
  removeTestData(fixture.folder)
}
