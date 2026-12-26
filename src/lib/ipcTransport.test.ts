// @vitest-environment jsdom
import { commands } from '../bindings'
import * as transport from './ipcTransport'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  COMPANION_TOKEN_STORAGE_KEY,
  consumeCompanionTokenFromHash,
  NOT_IN_WEB_VIEW,
} from './ipcTransport'

describe('ipcTransport', () => {
  it('extracts #token from location hash into sessionStorage and scrubs URL', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
    }
    const replaceState = vi.fn()

    const token = consumeCompanionTokenFromHash(
      { hash: '#token=abc123&view=ready', pathname: '/', search: '' },
      storage,
      { replaceState },
    )

    expect(token).toBe('abc123')
    expect(store.get(COMPANION_TOKEN_STORAGE_KEY)).toBe('abc123')
    expect(replaceState).toHaveBeenCalledWith(null, '', '/#view=ready')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    sessionStorage.clear()
  })

  function browser(answer: unknown) {
    vi.spyOn(transport, 'isWebCompanionBrowser').mockReturnValue(true)
    transport.setWebCompanionToken('reader')
    const request = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(answer)))
    vi.stubGlobal('fetch', request)
    return request
  }

  it('uses the generated argument names and result types without forwarding native options', async () => {
    const request = browser({ status: 'ok', data: [] })
    expect(await commands.searchTasks('/harbor', 'berth', { headers: { private: 'native-only' } }))
      .toEqual({ status: 'ok', data: [] })
    const [url, init] = request.mock.calls[0]
    expect(url).toBe('/api/invoke/search_tasks')
    expect(JSON.parse(String(init.body))).toEqual({ projectPath: '/harbor', query: 'berth' })
    expect(init.headers).toEqual({ Authorization: 'Bearer reader', 'Content-Type': 'application/json' })
    transport.setWebCompanionToken('editor')
    expect(await commands.listRunningWork()).toEqual([])
    expect(request.mock.calls[1][1].headers).toMatchObject({ Authorization: 'Bearer editor' })
  })

  it('does not send unsupported commands or their arguments', async () => {
    const request = browser(null)
    await expect(commands.findEditors()).rejects.toBe(NOT_IN_WEB_VIEW)
    expect(await commands.updateTaskField('/harbor', 'h-1', 'notes', 'private'))
      .toEqual({ status: 'error', error: NOT_IN_WEB_VIEW })
    expect(request).not.toHaveBeenCalled()
  })

  it('explains a missing command on an older server', async () => {
    browser({ status: 'error', error: "Command 'search_tasks' is not exposed over the Web View companion." })
    expect(await commands.searchTasks('/harbor', 'berth')).toEqual({ status: 'error', error: NOT_IN_WEB_VIEW })
  })

  it('stops sending requests immediately after disconnect', async () => {
    const request = browser(null)
    transport.clearWebCompanionToken()
    expect(await commands.listProjects()).toMatchObject({ status: 'error', error: expect.stringContaining('token') })
    expect(request).not.toHaveBeenCalled()
  })
})
