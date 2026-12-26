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
  await expect(page.getByTestId('project-permission-locked')).toHaveText(/^The Web View only shows this project/)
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
