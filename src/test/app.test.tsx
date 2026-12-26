// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { closeApp, renderApp, settle } from './app'

afterEach(closeApp)

it('keeps the delayed save of one app out of the next one', async () => {
  const first = await renderApp()
  const { useWorkspaceStore } = await import('../stores/workspace')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    await act(async () => { useWorkspaceStore.getState().openPreview('h-1') })
    expect(first.activeTab()).not.toBeNull()
    expect(first.stored.workspace).toBeUndefined()
    await closeApp()
    await vi.advanceTimersByTimeAsync(500)
    expect(first.stored.workspace).toBeUndefined()
  } finally {
    vi.useRealTimers()
  }

  const second = await renderApp()
  await settle(50)
  expect(second.stored.workspace).toBeUndefined()
})
