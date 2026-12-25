import { beforeEach, describe, expect, it, vi } from 'vitest'

const loadMock = vi.fn()

vi.mock('@tauri-apps/plugin-store', () => ({
  load: (...args: unknown[]) => loadMock(...args),
}))

import { getStore, resetStoreCache } from './storeCache'

describe('storeCache', () => {
  beforeEach(() => {
    resetStoreCache()
    loadMock.mockReset()
  })

  it('deduplicates concurrent and repeated loads for the same filename', async () => {
    const store = { get: vi.fn(), set: vi.fn(), save: vi.fn() }
    loadMock.mockResolvedValue(store)

    const [a, b] = await Promise.all([getStore('app.json'), getStore('app.json')])
    const c = await getStore('app.json')

    expect(a).toBe(store)
    expect(b).toBe(store)
    expect(c).toBe(store)
    expect(loadMock).toHaveBeenCalledTimes(1)
    expect(loadMock).toHaveBeenCalledWith('app.json', { defaults: {}, autoSave: false })
  })

  it('caches each filename independently', async () => {
    const appStore = { id: 'app' }
    const layoutStore = { id: 'layout' }
    loadMock.mockResolvedValueOnce(appStore).mockResolvedValueOnce(layoutStore)

    expect(await getStore('app.json')).toBe(appStore)
    expect(await getStore('layout.json')).toBe(layoutStore)
    expect(loadMock).toHaveBeenCalledTimes(2)
  })

  it('evicts failed loads so the next caller can retry', async () => {
    const recovered = { id: 'ok' }
    loadMock.mockRejectedValueOnce(new Error('transient io error')).mockResolvedValueOnce(recovered)

    await expect(getStore('settings.json')).rejects.toThrow('transient io error')
    expect(await getStore('settings.json')).toBe(recovered)
    expect(loadMock).toHaveBeenCalledTimes(2)
  })

  it('clears cached promises on resetStoreCache', async () => {
    const first = { id: 1 }
    const second = { id: 2 }
    loadMock.mockResolvedValueOnce(first).mockResolvedValueOnce(second)

    expect(await getStore('app.json')).toBe(first)
    resetStoreCache()
    expect(await getStore('app.json')).toBe(second)
    expect(loadMock).toHaveBeenCalledTimes(2)
  })
})
