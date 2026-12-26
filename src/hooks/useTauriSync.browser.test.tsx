// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanupApps, renderApp } from '../test/renderApp'
import * as transport from '../lib/ipcTransport'
import { useTauriSync } from './useTauriSync'

vi.mock('../lib/ipcTransport', { spy: true })

const PROJECT = '/projects/harbor'
const App = () => { useTauriSync(PROJECT); return <p>started</p> }

afterEach(async () => {
  await cleanupApps()
  transport.clearWebCompanionToken()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('starts in a browser, without the app, and looks for news when the page gets the focus', async () => {
  // Commands answer, but there is no window of the app to ask, as on a page of the companion.
  transport.setWebCompanionToken('reader')
  const request = vi.fn(async () => Response.json({ status: 'ok', data: 2 }))
  vi.stubGlobal('fetch', request)
  delete (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__
  vi.mocked(transport.isWebCompanionBrowser).mockReturnValue(true)
  const { host, client, unmount } = await renderApp(<App />)
  expect(host.textContent).toBe('started')
  client.setQueryData(['tasks', PROJECT], { revision: 1 })
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  // Changes are collected for a moment.
  await vi.waitFor(() => expect(client.getQueryState(['tasks', PROJECT])?.isInvalidated).toBe(true))
  await unmount()
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(request).toHaveBeenCalledExactlyOnceWith('/api/invoke/get_issue_revision', expect.objectContaining({
    body: JSON.stringify({ projectPath: PROJECT }),
  }))
})
