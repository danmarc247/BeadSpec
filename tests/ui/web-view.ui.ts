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
    if (path === '/api/invoke/list_projects') return route.fulfill({ json: { status: 'ok', data: [project] } })
    if (path === '/api/invoke/connect_project') return route.fulfill({ json: { status: 'ok', data: project } })
    if (path === '/api/invoke/list_tasks') return route.fulfill({ json: { status: 'ok', data: [] } })
    const error = `Command '${path.split('/').pop()}' is not exposed over the Web View companion.`
    return route.fulfill({ status: 400, json: { status: 'error', error } })
  })

  await page.goto('/index.html')
  const token = page.getByLabel('Session bearer token')
  await token.fill('wrong')
  await page.getByRole('button', { name: 'Connect' }).click()
  await expect(page.getByRole('alert')).toContainText('401')
  await token.fill(TOKEN)
  await page.getByRole('button', { name: 'Connect' }).click()

  const bar = page.getByTestId('web-companion-bar')
  await expect(bar).toContainText('Trying again')
  await page.getByRole('button', { name: /^No project/ }).click()
  await page.getByText('harbor', { exact: true }).first().click()

  // The server only reads, so the page offers no changes and says which views it has no data for.
  await page.getByTestId('project-permission-pill').click()
  await expect(page.getByTestId('project-permission-locked')).toHaveText(/^This link does not allow this action/)
  await expect(page.getByTestId('project-permission-control')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.goto(`/index.html#${encodeURIComponent(JSON.stringify({ view: 'costs' }))}`)
  await expect(page.locator('main')).toHaveText('This is not available in the Web View. Open it in the BeadSpec+ app.')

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
    created_at: since, updated_at: since, labels: [], dependencies: [], dependents: [], links: [], description: 'First draft',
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
      case 'get_task': return ok(issue)
      case 'get_task_history': return ok([])
      case 'get_needs_you': return ok({ items: [issue], put_off: [], waiting_total: 0 })
      case 'list_replies': return ok({ items: [], unchecked: 0 })
      case 'get_city_needs': return ok({
        info: { city_path: PROJECT, city_name: 'harbor', state: 'running', partial: false },
        questions: [{ id: 's1', title: 'Review checks', waiting_for: 'approval', last_active: since, rig: null }],
        failed: [], stuck: [], mail: [],
      })
      case 'get_session_question': return ok(decision)
      case 'answer_city_session': writes.push(args); return ok('not_waiting')
      case 'answer_question': writes.push(args); return ok({ kind: 'not_waiting', status: 'closed' })
      case 'add_comment': writes.push(args); return ok(null)
      case 'change_issues': {
        writes.push(args)
        const field = args.change.field === 'description' ? 'description' : 'title'
        const before = { ...issue, value: issue[field] }
        issue[field] = args.change.value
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
  await page.getByLabel('Description, markdown source').fill('Second draft')
  await description.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(description.getByText('Second draft')).toBeVisible()
  expect(writes.shift()).toMatchObject({ projectPath: PROJECT, issues: [{ id: issue.id, value: 'First draft' }], change: { kind: 'edit', field: 'description', value: 'Second draft' } })
  await page.getByLabel('Add a comment').fill('Updated')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByLabel('Add a comment')).toHaveValue('')
  expect(writes.shift()).toEqual({ projectPath: PROJECT, issueId: issue.id, body: 'Updated' })
  await page.getByRole('button', { name: 'Project: harbor' }).click()
  await page.getByText('island', { exact: true }).first().click()
  await expect(access).toHaveText('View only')
  await page.getByRole('button', { name: 'Project: island' }).click()
  await page.getByText('harbor', { exact: true }).first().click()
  await expect(access).toHaveText('Editor')
  await page.getByRole('button', { name: /^Needs you/ }).first().click()
  await page.getByText('Review checks', { exact: true }).first().click()
  await expect(page.getByRole('button', { name: 'Allow once' })).toBeVisible()
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  await page.getByLabel('Session bearer token').fill('b'.repeat(64))
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(access).toHaveText('View only')
  await page.getByRole('button', { name: /^Needs you/ }).first().click()
  await expect(page.locator('article footer')).toContainText('This link does not allow this action')
  await expect(page.getByLabel('Your answer')).toHaveCount(0)
  await expect(page.getByText('Review checks', { exact: true })).toHaveCount(0)
  expect(writes).toEqual([])
  expect(unexpected).toEqual([])
})
