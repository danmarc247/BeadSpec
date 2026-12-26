import { expect, test, type BrowserContext } from '@playwright/test'

// Keep credentials out of failure traces and route every network request through Playwright.
test.use({ trace: 'off', serviceWorkers: 'block' })

async function guardOrigin(context: BrowserContext, origin: string) {
  const unexpected: string[] = []
  context.on('request', request => {
    // Include redirects. Record only the resource type, never a URL, header or body.
    if (new URL(request.url()).origin !== origin) unexpected.push(request.resourceType())
  })
  await context.route(url => url.origin !== origin, route => route.abort())
  // Vite uses a local WebSocket for hot reload.
  await context.routeWebSocket(url => url.origin !== origin.replace(/^http/, 'ws'), async socket => {
    unexpected.push('websocket')
    await socket.close()
  })
  return unexpected
}

test('rejects off-origin traffic without reporting request data', async ({ context, page, baseURL }) => {
  const unexpected = await guardOrigin(context, new URL(baseURL!).origin)
  await page.evaluate(() => fetch('https://outside.invalid/api/check?private=example').catch(() => undefined))
  expect(unexpected).toEqual(['fetch'])
})

/** The app itself in a browser, without Tauri, as the companion serves it. Only its API is faked. */
const TOKEN = 'a'.repeat(64)
const PROJECT = '/work/harbor'

test('an expired private link never opens a workspace or requests project data', async ({ page }) => {
  let commands = 0
  await page.route('**/api/**', route => {
    if (new URL(route.request().url()).pathname.startsWith('/api/invoke/')) commands++
    return route.fulfill({ status: 401 })
  })
  await page.goto('/index.html#token=' + TOKEN)
  await expect(page.getByRole('alert')).toContainText('This session has ended')
  await expect(page.locator('[data-app-frame]')).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('')
  expect(commands).toBe(0)
})

test('starts without Tauri, asks for the token and connects again', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin
  const unexpected = await guardOrigin(context, origin)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  let isUp = true
  await page.route(url => url.origin === origin && url.pathname.startsWith('/api/'), async route => {
    if (!isUp) return route.abort()
    const request = route.request()
    if (await request.headerValue('authorization') !== `Bearer ${TOKEN}`) return route.fulfill({ status: 401, json: { error: 'No' } })
    const path = new URL(request.url()).pathname
    // Ends at once, like the stream of a companion that stops.
    if (path === '/api/events') return route.fulfill({ contentType: 'text/event-stream', body: 'event: ready\ndata: {}\n\n' })
    if (path === '/api/health') return route.fulfill({ json: { status: 'ok' } })
    const project = { project_path: PROJECT, project_id: 'p1', name: 'harbor', prefix: '', compatible: true, schema_message: '' }
    if (path === '/api/invoke/list_projects') return route.fulfill({ json: { status: 'ok', data: [project, { ...project, project_path: '/work/island', name: 'island' }] } })
    if (path === '/api/invoke/connect_project') return route.fulfill({ json: { status: 'ok', data: project } })
    if (path === '/api/invoke/list_tasks') return route.fulfill({ json: { status: 'ok', data: [] } })
    const error = `Command '${path.split('/').pop()}' is not exposed over the Web View companion.`
    return route.fulfill({ status: 400, json: { status: 'error', error } })
  })

  await page.goto('/index.html')
  const token = page.getByLabel('Session bearer token')
  await page.setViewportSize({ width: 320, height: 480 })
  const panel = page.getByTestId('web-companion-auth')
  await expect(panel.getByText('cat ~/.config/beadspec-server/token')).toBeVisible()
  await panel.getByText('Need to edit issues?').click()
  await expect(panel.getByText(/headless.sh editor-link/)).toBeVisible()
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.setViewportSize({ width: 1440, height: 900 })
  await token.fill(origin + '/#token=' + TOKEN)
  await token.press('Enter')
  await expect(page.getByRole('alert')).toContainText('address bar')
  await expect(page.locator('[data-app-frame]')).toHaveCount(0)
  await token.fill('wrong')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('alert')).toContainText('This token was rejected')
  await token.fill(TOKEN)
  await page.getByRole('button', { name: 'Connect' }).click()

  const bar = page.getByTestId('web-companion-bar')
  await expect(bar).toContainText('Trying again')
  await page.getByText('Missing a project?').click()
  await expect(page.getByText('--projects-in ~/code')).toBeVisible()
  await page.getByRole('button', { name: /^No project/ }).click()
  await page.getByText('harbor', { exact: true }).first().click()

  // A reader cannot grant access. Desktop links fall back to a usable view.
  await page.getByTestId('project-permission-pill').click()
  await expect(page.getByTestId('project-permission-locked')).toHaveText(/^This link does not allow this action/)
  await expect(page.getByTestId('project-permission-control')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.goto(`/index.html#${encodeURIComponent(JSON.stringify({ view: 'activity' }))}`)
  await expect(page.locator('main')).not.toContainText('not available in the Web View')
  await expect(page.getByTestId('project-permission-pill')).toBeVisible()

  isUp = false
  await expect(bar).toContainText('Trying again')
  isUp = true
  await page.waitForResponse('**/api/events')
  expect(unexpected, 'Web View requested resources outside its origin').toEqual([])
  expect(errors).toEqual([])
})

test('editor access follows the granted project and session, including stale decisions', async ({ context, page, baseURL }) => {
  const origin = new URL(baseURL!).origin
  const unexpected = await guardOrigin(context, origin)
  const projects = ['harbor', 'island'].map(name => ({
    project_path: `/work/${name}`, project_id: name, name, prefix: '', compatible: true, schema_message: '',
  }))
  const since = '2026-01-02T03:04:05Z'
  const issue = {
    id: 'h-1', title: 'Choose a route', issue_type: 'task', task_type: 'task', status: 'open', assignee: null, priority: 2,
    since, kind: 'question', text: 'Which route?', holds: 0, circle: [], finished_children: 0,
    created_at: since, updated_at: since, labels: ['human'] as string[], dependencies: [], dependents: [], links: [], description: 'First draft',
  }
  const decision = { request_id: 'r1', kind: 'approval', prompt: 'Run checks?', command: 'bun run check', is_complete: true, tool: null, description: null }
  const writes: unknown[] = []
  await page.route(url => url.origin === origin && url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const editor = await request.headerValue('authorization') === `Bearer ${TOKEN}`
    const path = new URL(request.url()).pathname
    if (path === '/api/events') return route.fulfill({ contentType: 'text/event-stream', body: 'event: ready\ndata: {}\n\n' })
    if (path === '/api/health') return route.fulfill({ json: { status: 'ok' } })
    const args = request.postDataJSON()
    const ok = (data: unknown) => route.fulfill({ json: { status: 'ok', data } })
    switch (path.split('/').pop()) {
      case 'list_projects': return ok(projects)
      case 'connect_project': return ok(projects.find(project => project.project_path === args.projectPath))
      case 'detect_project_capabilities': return ok({ has_beads: true, has_gas_city: true, has_git: false, has_openspec: false })
      case 'web_project_permission': return ok(editor && args.projectPath === PROJECT ? 'normal' : 'view_only')
      case 'list_tasks': return ok({ tasks: [], total_count: 0, revision: 1 })
      case 'search_tasks': return ok(args.projectPath === PROJECT && args.query === 'route' ? [issue] : [])
      case 'find_similar_issues': return ok(args.projectPath === PROJECT && args.title === 'Check the tide'
        ? [{ id: 'h-3', title: 'Check the tide tables', status: 'open' }] : [])
      case 'get_task': return ok(issue)
      case 'get_task_history': return ok([])
      case 'get_needs_you': return ok({ items: [issue], put_off: [], waiting_total: 0 })
      case 'list_replies': return ok({ items: [], unchecked: 0 })
      case 'web_run_costs': return ok([{ driver: 'codex', change_name: 'harbor', input_tokens: 80, output_tokens: 20, turns: 2, cost_usd_estimate: 1.25 }])
      case 'web_city_overview': return ok({ name: 'Harbor', agents: ['pilot'], providers: ['local'], rigs: ['board'] })
      case 'get_city_needs': return ok({
        info: { city_path: PROJECT, city_name: 'harbor', state: 'running', partial: false },
        questions: [{ id: 's1', title: 'Review checks', waiting_for: 'approval', last_active: since, rig: null }],
        failed: [], stuck: [], mail: [],
      })
      case 'get_session_question': return ok(decision)
      case 'answer_city_session': writes.push(args); return ok('not_waiting')
      case 'answer_question': writes.push(args); return ok({ kind: 'not_waiting', status: 'closed' })
      case 'add_comment': writes.push(args); return ok(null)
      case 'create_issue':
        writes.push(args)
        return args.issue.title === 'Lost reply' ? route.abort() : ok('h-2')
      case 'change_issues': {
        writes.push(args)
        const field = args.change.field === 'description' ? 'description' : 'title'
        const before = { ...issue, value: issue[field] }
        const change = args.change
        switch (change.kind) {
          case 'edit': issue[field] = change.value; break
          case 'priority': issue.priority = change.priority; break
          case 'assignee': issue.assignee = change.assignee; break
          case 'close': issue.status = 'closed'; break
          case 'status': issue.status = change.status; break
          case 'add_label': issue.labels.push(change.label); break
          case 'remove_label': issue.labels = issue.labels.filter(label => label !== change.label); break
        }
        return ok([{ id: issue.id, outcome: { kind: 'changed', before, after: { ...issue, value: issue[field] } } }])
      }
      default: return route.fulfill({ status: 400, json: { status: 'error', error: 'Unavailable' } })
    }
  })
  await page.goto(`/index.html#token=${TOKEN}`)
  await page.getByRole('button', { name: /^No project/ }).click()
  await page.getByText('harbor', { exact: true }).first().click()
  const access = page.getByTestId('project-permission-pill')
  await expect(access).toHaveText('Editor')
  await page.getByRole('button', { name: /^Needs you/ }).first().click()
  await page.getByText('Review checks', { exact: true }).first().click()
  await page.getByRole('button', { name: 'Do not allow' }).click()
  await expect(page.locator('article footer')).toContainText('nothing was sent')
  expect(writes.shift()).toEqual({ cityPath: PROJECT, sessionId: 's1', shown: decision, allow: false })
  await page.getByText('Choose a route', { exact: true }).first().click()
  await expect(page.getByRole('button', { name: 'Close without an answer' })).toHaveCount(0)
  await page.getByLabel('Your answer').fill('Route B')
  await page.getByRole('button', { name: 'Answer and close' }).click()
  await expect(page.locator('article footer')).toContainText('Your answer was not sent')
  expect(writes.shift()).toEqual({ projectPath: PROJECT, issueId: issue.id, expectedUpdatedAt: since, text: 'Route B', then: 'close', commentAdded: false })
  await page.getByRole('button', { name: 'Open issue' }).click()
  await page.getByRole('heading', { name: 'Choose a route' }).getByRole('button').click()
  const title = page.getByRole('textbox', { name: 'Title', exact: true })
  await title.fill('Choose a safe route')
  await title.press('Enter')
  await expect(page.getByRole('heading', { name: 'Choose a safe route' })).toBeVisible()
  expect(writes.shift()).toMatchObject({ projectPath: PROJECT, issues: [{ id: issue.id, value: 'Choose a route' }], change: { kind: 'edit', field: 'title', value: 'Choose a safe route' } })
  const description = page.getByRole('region', { name: 'Description', exact: true })
  await description.getByRole('button', { name: 'Edit', exact: true }).click()
  await description.getByRole('button', { name: 'Link an issue' }).click()
  await page.getByLabel('Search tasks to reference').fill('route')
  await page.getByRole('dialog').getByRole('button', { name: /h-1 Choose a safe route/ }).click()
  await expect(page.getByLabel('Description, markdown source')).toHaveValue(/Choose a safe route/)
  await page.getByLabel('Description, markdown source').fill('Second draft')
  await description.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(description.getByText('Second draft')).toBeVisible()
  expect(writes.shift()).toMatchObject({ projectPath: PROJECT, issues: [{ id: issue.id, value: 'First draft' }], change: { kind: 'edit', field: 'description', value: 'Second draft' } })
  await page.getByLabel('Add a comment').fill('Updated')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByLabel('Add a comment')).toHaveValue('')
  expect(writes.shift()).toEqual({ projectPath: PROJECT, issueId: issue.id, body: 'Updated' })
  const changed = async (change: object) => {
    await expect.poll(() => writes.length).toBe(1)
    expect(writes.shift()).toMatchObject({ projectPath: PROJECT, issues: [{ id: issue.id }], change })
  }
  await page.getByRole('button', { name: 'Needs decision' }).click()
  await changed({ kind: 'remove_label', label: 'human' })
  await page.getByRole('button', { name: /^Priority:/ }).click()
  await page.getByRole('button', { name: /^Priority 1, high High$/i }).click()
  await changed({ kind: 'priority', priority: 1 })
  await page.getByRole('button', { name: '+ assignee' }).click()
  const assignee = page.getByPlaceholder('Assignee…')
  await assignee.fill('Alex')
  await assignee.press('Enter')
  await changed({ kind: 'assignee', assignee: 'Alex' })
  await page.getByRole('button', { name: '+ Add label' }).click()
  const label = page.getByLabel('New label')
  await label.fill('urgent')
  await label.press('Enter')
  await changed({ kind: 'add_label', label: 'urgent' })
  await page.getByRole('button', { name: 'Remove urgent' }).click()
  await changed({ kind: 'remove_label', label: 'urgent' })
  await page.locator('[data-tour="issue-close"]').click()
  await changed({ kind: 'close', force: false })
  await page.getByRole('button', { name: 'closed', exact: true }).click()
  await page.getByRole('button', { name: 'open', exact: true }).click()
  await changed({ kind: 'status', status: 'open' })
  await page.getByRole('button', { name: 'All', exact: true }).first().click()
  const newIssue = page.getByLabel('New issue', { exact: true })
  await expect(newIssue).toBeEnabled()
  await page.keyboard.press('n')
  const dialog = page.getByRole('dialog')
  const newTitle = dialog.getByLabel('Title', { exact: true })
  await newTitle.fill('Lost reply')
  await dialog.getByRole('button', { name: 'Create issue' }).click()
  await expect(dialog.getByRole('alert')).toContainText('The issue may have been created')
  await expect(newTitle).toHaveValue('Lost reply')
  expect(writes.shift()).toMatchObject({ projectPath: PROJECT, issue: { title: 'Lost reply' } })
  expect(writes).toEqual([])
  await newTitle.fill('Check the tide')
  await expect(dialog.getByRole('region', { name: 'Similar issues' })).toContainText('Check the tide tables')
  await dialog.getByRole('button', { name: 'Parent issue: None. Choose' }).click()
  await page.getByLabel('Search tasks to reference').fill('route')
  await page.getByRole('dialog').getByRole('button', { name: /h-1 Choose a safe route/ }).click()
  await dialog.getByRole('button', { name: 'Create issue' }).click()
  await expect(dialog).toContainText('h-2 was created')
  expect(writes.shift()).toMatchObject({ projectPath: PROJECT, issue: { title: 'Check the tide', issue_type: 'task', priority: 2, parent: 'h-1' } })
  await dialog.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Project: harbor' }).click()
  await page.getByText('island', { exact: true }).first().click()
  await expect(access).toHaveText('View only')
  await expect(newIssue).toBeDisabled()
  await page.getByRole('button', { name: 'Project: island' }).click()
  await page.getByText('harbor', { exact: true }).first().click()
  await expect(access).toHaveText('Editor')
  await page.getByRole('button', { name: /^Needs you/ }).first().click()
  await page.getByText('Review checks', { exact: true }).first().click()
  await expect(page.getByRole('button', { name: 'Allow once' })).toBeVisible()
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect(page.locator('[data-app-frame]')).toHaveCount(0)
  await expect(page.getByText('Review checks', { exact: true })).toHaveCount(0)
  await page.keyboard.press('n')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByLabel('Session bearer token').fill('b'.repeat(64))
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(access).toHaveText('View only')
  await page.getByRole('button', { name: /^Needs you/ }).first().click()
  await expect(page.locator('article footer')).toContainText('This link does not allow this action')
  await expect(page.getByLabel('Your answer')).toHaveCount(0)
  await expect(page.getByText('Review checks', { exact: true })).toHaveCount(0)
  await page.goto(`/index.html#${encodeURIComponent(JSON.stringify({ view: 'gascity' }))}`)
  await expect(page.getByRole('heading', { name: 'Gas City · Harbor' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Agents', exact: true })).toContainText('pilot')
  await expect(page.getByRole('region', { name: 'Rigs', exact: true })).toContainText('board')
  await page.goto(`/index.html#${encodeURIComponent(JSON.stringify({ view: 'costs' }))}`)
  await expect(page.getByText('Total tokens', { exact: true })).toBeVisible()
  await expect(page.getByText('$1.25', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /Local logs/ })).toHaveCount(0)
  expect(writes).toEqual([])
  expect(unexpected).toEqual([])
})

test.describe('portrait Web View', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('browser Back preserves the list and Forward restores the issue', async ({ page }) => {
    const project = { project_path: PROJECT, project_id: 'p1', name: 'harbor', prefix: '', compatible: true, schema_message: '' }
    const since = '2026-01-02T03:04:05Z'
    const tasks = Array.from({ length: 100 }, (_, i) => ({
      id: 'h-' + i, title: 'Inspect berth ' + i, issue_type: 'task', task_type: 'task', status: 'open', priority: 2,
      run_id: null, is_system: false, due_at: null, worker_provenance: null, assignee: null,
      created_at: since, updated_at: since, labels: [], dependencies: [], dependents: [], links: [], description: 'Check the dock',
    }))
    await page.route('**/api/**', route => {
      const request = route.request()
      const ok = (data: unknown) => route.fulfill({ json: { status: 'ok', data } })
      switch (new URL(request.url()).pathname.split('/').pop()) {
        case 'events': return route.fulfill({ contentType: 'text/event-stream', body: 'event: ready\ndata: {}\n\n' })
        case 'list_projects': return ok([project])
        case 'connect_project': return ok(project)
        case 'detect_project_capabilities': return ok({ has_beads: true })
        case 'web_project_permission': return ok('view_only')
        case 'list_tasks': return ok({ tasks, total_count: tasks.length, revision: 1 })
        case 'get_task': return ok(tasks.find(t => t.id === request.postDataJSON().issueId))
        case 'get_task_history': return ok([])
        default: return route.fulfill({ status: 400, json: { status: 'error', error: 'Unavailable' } })
      }
    })
    await page.goto('/index.html#token=' + TOKEN)
    await page.getByRole('navigation', { name: 'Mobile views' }).getByRole('button', { name: 'All', exact: true }).tap()
    const rows = page.locator('[data-issue-row]')
    await expect(rows.first()).toBeVisible()
    const list = rows.first().locator('xpath=ancestor::div[contains(@class,"overflow-y-auto")][1]')
    await list.evaluate(el => { el.scrollTop = 850 })
    const id = await list.evaluate(async el => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const rect = el.getBoundingClientRect()
      return document.elementFromPoint(rect.x + 55, rect.y + rect.height / 2)?.closest('[data-issue-row]')?.getAttribute('data-issue-row')
    })
    expect(id).toBeTruthy()
    const row = page.locator(`[data-issue-row="${id}"]`)
    const position = await list.evaluate(el => el.scrollTop)
    expect(position).toBeGreaterThan(0)
    const address = page.url()
    const length = await page.evaluate(() => history.length)
    await row.tap()
    const back = page.getByRole('button', { name: 'Back to the list', exact: true })
    await expect(back).toBeVisible()
    await expect(page.locator('[data-tour="issue-tab"]')).toHaveText(['Details', /Dependencies/, 'Activity'])
    expect(await page.evaluate(() => history.length)).toBe(length + 1)
    expect(decodeURIComponent(page.url())).toContain('"taskId":"' + id + '"')
    await page.goBack()
    await expect(back).toHaveCount(0)
    await expect(page).toHaveURL(address)
    expect(await list.evaluate(el => el.scrollTop)).toBe(position)
    await page.goForward()
    await expect(back).toBeVisible()
    expect(decodeURIComponent(page.url())).toContain('"taskId":"' + id + '"')
    await back.tap()
    await expect(page).toHaveURL(address)
    await page.reload()
    await expect(rows.first()).toBeVisible()
    await expect(back).toHaveCount(0)
  })

  test('sign in, search and create a child issue by touch', async ({ page, context, baseURL }) => {
    const origin = new URL(baseURL!).origin
    const unexpected = await guardOrigin(context, origin)
    const project = { project_path: PROJECT, project_id: 'p1', name: 'harbor', prefix: '', compatible: true, schema_message: '' }
    const parent = { id: 'h-1', title: 'Manage berth reservations', status: 'open', score: 100 }
    const created: unknown[] = []
    await page.route(url => url.origin === origin && url.pathname.startsWith('/api/'), async route => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (await request.headerValue('authorization') !== 'Bearer ' + TOKEN) return route.fulfill({ status: 401 })
      if (path === '/api/health') return route.fulfill({ json: { status: 'ok' } })
      if (path === '/api/events') return route.fulfill({ contentType: 'text/event-stream', body: 'event: ready\ndata: {}\n\n' })
      const args = request.postDataJSON()
      const ok = (data: unknown) => route.fulfill({ json: { status: 'ok', data } })
      switch (path.split('/').pop()) {
        case 'list_projects': return ok([project, { ...project, project_path: '/work/island', name: 'island' }])
        case 'connect_project': return ok(project)
        case 'web_project_permission': return ok('normal')
        case 'detect_project_capabilities': return ok({ has_beads: true })
        case 'list_tasks': return ok({ tasks: [], total_count: 0, revision: 1 })
        case 'find_similar_issues': return ok([])
        case 'search_tasks': return ok(args.projectPath === PROJECT && args.query === 'berth' ? [parent] : [])
        case 'create_issue': created.push(args.issue); return ok('h-2')
        default: return route.fulfill({ status: 400, json: { status: 'error', error: 'Unavailable' } })
      }
    })
    await page.goto('/index.html')
    const token = page.getByLabel('Session bearer token')
    await token.fill(TOKEN)
    await page.getByRole('button', { name: 'Connect', exact: true }).tap()
    await page.getByRole('button', { name: /^No project/ }).tap()
    await page.getByText('harbor', { exact: true }).first().tap()
    const nav = page.getByRole('navigation', { name: 'Mobile views' })
    await nav.getByRole('button', { name: 'More views' }).tap()
    await page.getByText('Search issues and actions', { exact: true }).tap()
    const search = page.getByLabel('Search actions, views, settings and issues')
    await search.fill('berth')
    await expect(page.getByRole('listbox', { name: 'Results' })).toContainText(parent.title)
    await page.keyboard.press('Escape')
    await nav.getByRole('button', { name: 'All', exact: true }).tap()
    await page.getByLabel('New issue', { exact: true }).tap()
    const form = page.getByRole('dialog', { name: /New issue/ })
    await form.getByLabel('Title', { exact: true }).fill('Check berth depth')
    // Mobile browsers pan and shrink the visual viewport with the keyboard open.
    await page.evaluate(() => {
      const viewport = window.visualViewport!
      Object.defineProperty(viewport, 'height', { configurable: true, value: 405 })
      Object.defineProperty(viewport, 'offsetTop', { configurable: true, value: 42 })
      viewport.dispatchEvent(new Event('resize'))
    })
    await expect.poll(() => form.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(447)
    await form.getByRole('button', { name: 'Parent issue: None. Choose' }).tap()
    await page.getByLabel('Search tasks to reference').fill('berth')
    await page.getByRole('button', { name: /h-1 Manage berth reservations/ }).tap()
    await page.evaluate(() => {
      const viewport = window.visualViewport!
      Reflect.deleteProperty(viewport, 'height')
      Reflect.deleteProperty(viewport, 'offsetTop')
      viewport.dispatchEvent(new Event('resize'))
    })
    const submit = form.getByRole('button', { name: 'Create issue' })
    await expect(submit).toBeInViewport()
    for (const el of [page.getByTestId('web-companion-bar'), page.locator('[data-mobile-nav]'), form, form.locator('fieldset')]) {
      expect(await el.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    }
    await submit.tap()
    await expect(page.getByRole('dialog')).toContainText('h-2 was created')
    expect(created).toMatchObject([{ title: 'Check berth depth', parent: parent.id }])
    expect(unexpected).toEqual([])
  })
})
