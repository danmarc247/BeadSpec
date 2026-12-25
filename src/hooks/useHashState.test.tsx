// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HashStateProvider, useSetAppState } from '../contexts/HashStateContext'
import { cleanUp, render } from '../test/render'

let setAppState: ReturnType<typeof useSetAppState>

function Probe() {
  setAppState = useSetAppState()
  return null
}

describe('useHashSync search history handling', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers()
    window.history.replaceState(null, '', '#%7B%22view%22%3A%22all%22%2C%22filters%22%3A%7B%22status%22%3A%5B%22open%22%5D%7D%7D')
  })

  afterEach(async () => {
    await cleanUp()
    window.history.replaceState(null, '', '/')
  })

  it('uses throttled/debounced replaceState and never pushState for search-only edits', async () => {
    const pushSpy = vi.spyOn(window.history, 'pushState')
    const replaceSpy = vi.spyOn(window.history, 'replaceState')

    await render(<HashStateProvider><Probe /></HashStateProvider>, { parts: false })
    pushSpy.mockClear()
    replaceSpy.mockClear()

    // Burst of rapid keystrokes: leading replaceState + single trailing replaceState, zero pushState.
    for (const partial of ['h', 'ha', 'har', 'harb', 'harbo', 'harbor']) {
      await act(async () => { setAppState({ filters: { status: ['open'], search: partial } }) })
    }

    expect(pushSpy).not.toHaveBeenCalled()
    expect(replaceSpy).toHaveBeenCalledTimes(1)

    await act(async () => { vi.advanceTimersByTime(300) })

    expect(pushSpy).not.toHaveBeenCalled()
    expect(replaceSpy).toHaveBeenCalledTimes(2)
    expect(decodeURIComponent(window.location.hash)).toContain('"search":"harbor"')

    // Non-search navigation still pushes a history entry.
    await act(async () => { setAppState({ view: 'ready' }) })
    expect(pushSpy).toHaveBeenCalledTimes(1)

    pushSpy.mockRestore()
    replaceSpy.mockRestore()
  })
})
