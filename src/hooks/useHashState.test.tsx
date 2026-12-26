// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HashStateProvider, useSetAppState } from '../contexts/HashStateContext'
import * as transport from '../lib/ipcTransport'
import { useWorkspaceStore } from '../stores/workspace'
import { useProjectStore } from './useProject'
import { cleanUp, render } from '../test/render'

vi.mock('../lib/ipcTransport', { spy: true })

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
    vi.restoreAllMocks()
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true)
    useProjectStore.setState(useProjectStore.getInitialState(), true)
    window.history.replaceState(null, '', '/')
  })

  it('keeps one detail entry and ignores it after switching projects', async () => {
    vi.mocked(transport.isWebCompanionBrowser).mockReturnValue(true)
    const workspace = useWorkspaceStore.getState()
    workspace.setNarrow(true)
    useProjectStore.setState({ activeProjectId: 'harbor' })
    await render(<HashStateProvider><Probe /></HashStateProvider>, { parts: false })
    const push = vi.spyOn(window.history, 'pushState')
    await act(async () => {
      workspace.openPreview('h-1')
      workspace.openPreview('h-2')
      vi.advanceTimersByTime(200)
    })
    expect(push).toHaveBeenCalledTimes(1)
    expect(decodeURIComponent(location.hash)).toContain('h-2')
    const entry = history.state
    const address = location.href
    expect(address).not.toContain('harbor')
    await act(async () => {
      workspace.resetAll()
      useProjectStore.setState({ activeProjectId: 'island' })
      history.replaceState(entry, '', address)
      window.dispatchEvent(new PopStateEvent('popstate', { state: entry }))
    })
    expect(useWorkspaceStore.getState().side).toBe('list')
    expect(decodeURIComponent(location.hash)).not.toContain('h-2')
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
