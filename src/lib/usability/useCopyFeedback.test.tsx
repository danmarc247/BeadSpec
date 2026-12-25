// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCopyFeedback } from './useCopyFeedback'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root | null = null

describe('useCopyFeedback (TDD)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    if (root) act(() => root?.unmount())
    root = null
    host.remove()
    vi.useRealTimers()
  })

  it('copies text, exposes copiedKey, and resets after timeout without leaking timers', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    let api: ReturnType<typeof useCopyFeedback> | null = null
    function Probe() {
      api = useCopyFeedback(1500)
      return <span data-testid="state">{api.copiedKey ?? 'idle'}</span>
    }

    act(() => {
      root = createRoot(host)
      root.render(<Probe />)
    })

    expect(host.textContent).toBe('idle')
    await act(async () => {
      const ok = await api!.copy('issue', 'BEADSPEC-1: Title')
      expect(ok).toBe(true)
    })
    expect(writeText).toHaveBeenCalledWith('BEADSPEC-1: Title')
    expect(host.textContent).toBe('issue')

    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(host.textContent).toBe('idle')
  })
})
