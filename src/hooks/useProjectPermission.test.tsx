// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanupApps, mockCommands, renderApp, settle } from '../test/renderApp'
import * as transport from '../lib/ipcTransport'
import { resolveProjectPermission, WEB_VIEW_EXPLANATION } from '../lib/projectGovernance'
import { useViewOnlyProps } from './useProjectPermission'

vi.mock('../lib/ipcTransport', { spy: true })

afterEach(async () => {
  await cleanupApps()
  vi.restoreAllMocks()
})

it('follows the news that the issues are on a shared server, without asking itself', async () => {
  const Save = () => <button {...useViewOnlyProps('/projects/harbor')}>Save</button>
  const calls = mockCommands({})
  const { host, client } = await renderApp(<Save />)
  const button = host.querySelector('button')!
  expect(button.disabled).toBe(false)
  await act(async () => { client.setQueryData(['project-backend-status', '/projects/harbor'], { shared_server: true }) })
  await settle()
  expect(button.disabled).toBe(true)
  expect(button.title).toContain('View only')
  expect(calls).toEqual([])
})

it('is View only in the browser of the Web View, whatever is set', async () => {
  vi.mocked(transport.isWebCompanionBrowser).mockReturnValue(true)
  const Save = () => <button {...useViewOnlyProps('/projects/harbor')}>Save</button>
  mockCommands({})
  const { host } = await renderApp(<Save />)
  expect(host.querySelector('button')).toMatchObject({ disabled: true, title: WEB_VIEW_EXPLANATION })
  expect(resolveProjectPermission({ projectPermissions: { '/projects/harbor': 'full' } }, '/projects/harbor')).toBe('view_only')
})
