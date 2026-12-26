// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as transport from '../lib/ipcTransport'
import type { CompanionEvent, StreamState } from '../lib/webTransport'
import { cleanupApps, renderApp } from '../test/renderApp'
import { WebCompanionBridge } from './WebCompanionBridge'

vi.mock('../lib/ipcTransport', { spy: true })

let onEvent: (event: CompanionEvent) => void
let onState: (state: StreamState) => void

beforeEach(() => {
  vi.mocked(transport.isWebCompanionBrowser).mockReturnValue(true)
  vi.mocked(transport.subscribeWebCompanionEvents).mockImplementation((event, state) => {
    onEvent = event
    onState = state!
    return () => {}
  })
  transport.setWebCompanionToken('token')
})
afterEach(async () => {
  await cleanupApps()
  window.sessionStorage.clear()
  vi.restoreAllMocks()
})

it('shows the real state of the connection and reads everything again after a new one', async () => {
  const { host, client } = await renderApp(<WebCompanionBridge />)
  const label = () => host.querySelector('[role=status]')!.textContent
  expect(label()).toContain('Connecting')
  await act(async () => onState('live'))
  expect(label()).toContain('Live')
  await act(async () => onState('reconnecting'))
  expect(label()).toContain('No connection')
  client.setQueryData(['tasks'], [])
  await act(async () => { onState('live'); onEvent({ event: 'ready', data: '{}' }) })
  expect(label()).toContain('Live')
  expect(client.getQueryState(['tasks'])?.isInvalidated).toBe(true)
})

it('asks for a new token when the server does not know the old one', async () => {
  const { host } = await renderApp(<WebCompanionBridge />)
  await act(async () => onState('refused'))
  expect(host.querySelector('[role=alert]')!.textContent).toContain('This session has ended')
  expect(host.querySelector('input')).not.toBeNull()
  expect(transport.getWebCompanionToken()).toBe('')
})

it('mounts the workspace only after authentication and clears cached data on refusal', async () => {
  const { host, client } = await renderApp(
    <WebCompanionBridge>{bar => <>{bar}<main>Private workspace</main></>}</WebCompanionBridge>,
  )
  expect(host.querySelector('main')).toBeNull()
  await act(async () => onState('live'))
  expect(host.querySelector('main')).not.toBeNull()
  client.setQueryData(['tasks'], ['private'])
  await act(async () => onState('refused'))
  expect(host.querySelector('main')).toBeNull()
  expect(client.getQueryData(['tasks'])).toBeUndefined()
})
