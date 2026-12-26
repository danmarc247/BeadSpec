import { expect, test } from '@playwright/test'

/** The app itself in a browser, without Tauri, as the companion serves it. Only its API is faked. */
const TOKEN = 'a'.repeat(64)
const PROJECT = '/work/harbor'

test('starts without Tauri, asks for the token and connects again', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  let isUp = true
  await page.route('**/api/**', async route => {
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
  await page.goto(`/index.html#${encodeURIComponent(JSON.stringify({ view: 'needs-you' }))}`)
  await expect(page.locator('main')).toHaveText('This is not available in the Web View. Open it in the BeadSpec+ app.')

  isUp = false
  await expect(bar).toContainText('Trying again')
  isUp = true
  await page.waitForResponse('**/api/events')
  expect(errors).toEqual([])
})
