// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setWebCompanionToken, clearWebCompanionToken } from '../../lib/ipcTransport'
import { useProjectStore } from '../../hooks/useProject'
import { cleanupApps, renderApp, settle } from '../../test/renderApp'
import { BrowserCity } from './BrowserCity'

beforeEach(() => setWebCompanionToken('reader'))
afterEach(async () => {
  clearWebCompanionToken()
  await cleanupApps()
  vi.unstubAllGlobals()
})

it('reads only the active project and shows configured names separately from the example', async () => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  useProjectStore.setState({ activeProject: '/work/harbor' })
  const fetchCity = vi.fn(async () => Response.json({
    status: 'ok', data: { name: 'Harbor', agents: ['pilot'], providers: ['local'], rigs: [] },
  }))
  vi.stubGlobal('fetch', fetchCity)
  const { host } = await renderApp(<BrowserCity />)
  await settle()
  expect(fetchCity).toHaveBeenCalledExactlyOnceWith('/api/invoke/web_city_overview', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ projectPath: '/work/harbor' }),
  }))
  expect(host.querySelector('h2')?.textContent).toContain('Harbor')
  expect(host.querySelector('section[aria-label="Agents"]')?.textContent).toContain('pilot')
  expect(host.querySelector('section[aria-label="Providers"]')?.textContent).toContain('local')
  expect(host.querySelector('section[aria-label="Rigs"]')?.textContent).toContain('None listed in city.toml')
})

it('reports a refused city instead of showing an empty inventory', async () => {
  useProjectStore.setState({ activeProject: '/work/other' })
  vi.stubGlobal('fetch', async () => Response.json({ status: 'error', error: 'Project not available' }, { status: 400 }))
  const { host } = await renderApp(<BrowserCity />)
  await settle()
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Project not available')
  expect(host.querySelector('section[aria-label="Agents"]')).toBeNull()
})
