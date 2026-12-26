// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { clearWebCompanionToken, setWebCompanionToken } from '../lib/ipcTransport'
import { useModuleSettingsStore } from '../stores/moduleSettings'
import { cleanupApps, renderApp, settle } from '../test/renderApp'
import { WebGitSummary } from './WebGitSummary'

const defaults = useModuleSettingsStore.getState()
afterEach(async () => {
  await cleanupApps()
  clearWebCompanionToken()
  useModuleSettingsStore.setState(defaults)
  vi.unstubAllGlobals()
})

it('only shows the selected checkout and keeps the token out of the query key', async () => {
  setWebCompanionToken('secret-token')
  useModuleSettingsStore.setState({ enableGitCodeViews: true })
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ status: 'ok', data: { branch: 'topic/work', commit: 'abc123456789' } }))
    .mockResolvedValueOnce(Response.json({ status: 'ok', data: { branch: null, commit: 'def123456789' } }))
    .mockResolvedValueOnce(Response.json({ status: 'ok', data: null }))
  vi.stubGlobal('fetch', fetch)
  const { host, client, rerender } = await renderApp(<WebGitSummary projectPath="/one" />)
  await settle()
  expect(fetch).toHaveBeenCalledWith('/api/invoke/web_git_summary', expect.objectContaining({ body: '{"projectPath":"/one"}' }))
  expect(client.getQueryCache().getAll().map(query => query.queryHash).join()).not.toContain('secret-token')
  expect(host.textContent).toContain('topic/work')
  expect(host.textContent).toContain('abc123456789')
  await rerender(<WebGitSummary projectPath="/two" />)
  expect(host.textContent).not.toContain('topic/work')
  await settle()
  expect(host.textContent).toContain('Detached HEAD')
  await rerender(<WebGitSummary projectPath="/three" />)
  await settle()
  expect(host.textContent).toBe('')
})

it('skips Git when hidden', async () => {
  setWebCompanionToken('secret-token')
  useModuleSettingsStore.setState({ enableGitCodeViews: false })
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  await renderApp(<WebGitSummary projectPath="/one" />)
  expect(fetch).not.toHaveBeenCalled()
})
