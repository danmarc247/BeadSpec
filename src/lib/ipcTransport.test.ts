import { describe, expect, it, vi } from 'vitest'
import {
  COMPANION_TOKEN_STORAGE_KEY,
  consumeCompanionTokenFromHash,
  mapCommandArgs,
  wrapWithWebCompanionTransport,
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

  it('maps positional command arguments into named wire payloads', () => {
    expect(mapCommandArgs('getTask', ['/repo/app', 'BEAD-42'])).toEqual({
      projectPath: '/repo/app',
      issueId: 'BEAD-42',
    })
    expect(mapCommandArgs('buildTaskContextPack', ['/repo/app', 'add-auth', '1.1', 8000])).toEqual({
      projectPath: '/repo/app',
      changeSlug: 'add-auth',
      taskNum: '1.1',
      budgetChars: 8000,
    })
  })

  it('routes commands over HTTP invoke in Web View browser mode and leaves Tauri mode untouched', async () => {
    const nativeFn = vi.fn(async () => ({ status: 'ok' as const, data: ['native'] }))
    const native = { listObservedProjects: nativeFn }

    // Tauri mode passes through directly
    const desktop = wrapWithWebCompanionTransport(native, { isBrowser: () => false })
    expect(await desktop.listObservedProjects()).toEqual({ status: 'ok', data: ['native'] })
    expect(nativeFn).toHaveBeenCalledTimes(1)

    // Web View browser mode dispatches over /api/invoke/<wire> with Bearer header
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe('/api/invoke/list_observed_projects')
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok-xyz')
      return new Response(JSON.stringify({ status: 'ok', data: ['/srv/harbor'] }), { status: 200 })
    }) as unknown as typeof fetch

    const web = wrapWithWebCompanionTransport(native, {
      isBrowser: () => true,
      getToken: () => 'tok-xyz',
      fetchImpl: fetchMock,
    })
    expect(await web.listObservedProjects()).toEqual({ status: 'ok', data: ['/srv/harbor'] })
    expect(nativeFn).toHaveBeenCalledTimes(1)
  })
})
