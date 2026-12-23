// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLiveModeStore } from '../../stores/liveModeStore'
import { cleanUp, click, find, press, render, wait } from '../../test/render'
import { LiveModeToggle } from './LiveModeToggle'

function renderToggle(client: QueryClient, extra?: React.ReactNode) {
  return render(
    <QueryClientProvider client={client}>
      <LiveModeToggle />
      {extra}
    </QueryClientProvider>,
  )
}

describe('LiveModeToggle', () => {
  let client: QueryClient

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    useLiveModeStore.getState().reset()
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  })

  afterEach(async () => {
    client.clear()
    await cleanUp()
  })

  it('renders off by default with data-tour hook and accessible pressed state', async () => {
    await renderToggle(client)

    const root = document.querySelector('[data-tour="live-mode-toggle"]')
    expect(root).not.toBeNull()

    const toggleBtn = find<HTMLButtonElement>('button', /^Live refresh: off$/)
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false')
    expect(toggleBtn.textContent).toContain('Live')
    expect(document.querySelector('[data-live-pulse]')).toBeNull()
  })

  it('toggles Live Mode on and off and reflects active state and cadence', async () => {
    await renderToggle(client)

    const toggleBtn = find<HTMLButtonElement>('button', /^Live refresh: off$/)
    await click(toggleBtn)

    expect(useLiveModeStore.getState().enabled).toBe(true)
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true')
    expect(toggleBtn.getAttribute('aria-label')).toBe('Live refresh: on, every 5 seconds')
    expect(document.body.textContent).toContain('5s')

    await click(toggleBtn)
    expect(useLiveModeStore.getState().enabled).toBe(false)
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false')
  })

  it('opens the cadence menu, navigates with keyboard, and switches interval', async () => {
    await renderToggle(client)

    const cadenceTrigger = find<HTMLButtonElement>('button', /^Live refresh interval: 5s$/)
    await click(cadenceTrigger)

    const group = document.querySelector('[role="radiogroup"]')
    expect(group).not.toBeNull()

    const five = find<HTMLButtonElement>('[role="radio"]', /Every 5 seconds/)
    const fifteen = find<HTMLButtonElement>('[role="radio"]', /Every 15 seconds/)
    const thirty = find<HTMLButtonElement>('[role="radio"]', /Every 30 seconds/)

    expect(five.getAttribute('aria-checked')).toBe('true')
    expect(fifteen.getAttribute('aria-checked')).toBe('false')
    expect(thirty.getAttribute('aria-checked')).toBe('false')

    // ArrowDown/ArrowRight move forward, ArrowUp/ArrowLeft move backward.
    await act(async () => { five.focus() })
    await press('ArrowDown')
    expect(document.activeElement).toBe(fifteen)
    await press('ArrowRight')
    expect(document.activeElement).toBe(thirty)
    await press('ArrowUp')
    expect(document.activeElement).toBe(fifteen)
    await press('ArrowLeft')
    expect(document.activeElement).toBe(five)
    await press('ArrowDown')
    expect(document.activeElement).toBe(fifteen)

    // Clicking selects 15s and closes the popover.
    await click(fifteen)
    expect(useLiveModeStore.getState().intervalMs).toBe(15_000)
    expect(document.querySelector('[role="radiogroup"]')).toBeNull()

    // Reopen and verify 15s is now checked.
    const updatedTrigger = find<HTMLButtonElement>('button', /^Live refresh interval: 15s$/)
    await click(updatedTrigger)
    expect(find<HTMLButtonElement>('[role="radio"]', /Every 15 seconds/).getAttribute('aria-checked')).toBe('true')
  })

  it('shows paused-while-hidden status and last-updated timestamp in the popover', async () => {
    const now = Date.now()
    useLiveModeStore.getState().setEnabled(true)
    useLiveModeStore.getState().setPausedHidden(true)
    useLiveModeStore.getState().markSynced(now - 10_000)

    await renderToggle(client)

    const toggleBtn = find<HTMLButtonElement>('button', /^Live refresh: on, paused while hidden$/)
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true')

    const cadenceTrigger = find<HTMLButtonElement>('button', /^Live refresh interval: 5s$/)
    await click(cadenceTrigger)

    expect(document.body.textContent).toContain('Paused while hidden')
    expect(document.body.textContent).toMatch(/Updated 1\ds ago/)
  })

  it('uses motion-safe pulse ring only when Live Mode is active and fetching', async () => {
    let resolveQuery: ((val: string) => void) | null = null
    function PendingQuery() {
      useQuery({
        queryKey: ['tasks', '/projects/harbor'],
        queryFn: () => new Promise<string>((resolve) => { resolveQuery = resolve }),
      })
      return null
    }

    useLiveModeStore.getState().setEnabled(true)
    await renderToggle(client, <PendingQuery />)

    const pulse = document.querySelector('[data-live-pulse]')
    expect(pulse).not.toBeNull()
    expect(pulse?.className).toContain('motion-safe:animate-pulse')
    expect(pulse?.className).not.toMatch(/(^|\s)animate-pulse(\s|$)/)

    await act(async () => {
      resolveQuery?.('done')
    })
    await wait()
    expect(document.querySelector('[data-live-pulse]')).toBeNull()
  })

  it('supports keyboard toggle and Escape dismissal on the cadence menu', async () => {
    await renderToggle(client)

    const cadenceTrigger = find<HTMLButtonElement>('button', /^Live refresh interval: 5s$/)
    await click(cadenceTrigger)
    expect(document.querySelector('[role="radiogroup"]')).not.toBeNull()

    await press('Escape')
    expect(document.querySelector('[role="radiogroup"]')).toBeNull()
  })
})
