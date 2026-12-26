// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLiveModeStore } from '../stores/liveModeStore'
import { showValues } from '../lib/changeRunner'
import { cleanUp, mockBackend, render, unmount } from '../test/render'
import { useLiveRefresh } from './useLiveRefresh'

const PROJECT = '/projects/harbor'
const OTHER_PROJECT = '/projects/tidepool'

function setVisibilityState(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  })
  document.dispatchEvent(new Event('visibilitychange'))
}

function Harness({ project }: { project?: string }) {
  useLiveRefresh(project)
  return null
}

function renderWithClient(client: QueryClient, ui: React.ReactNode) {
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

describe('useLiveRefresh', () => {
  let client: QueryClient

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-23T12:00:00Z'))
    useLiveModeStore.getState().reset()
    setVisibilityState('visible')
    client = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    })
  })

  afterEach(async () => {
    setVisibilityState('visible')
    client.clear()
    await cleanUp()
  })

  it('does not invalidate queries while disabled or without an active project', async () => {
    client.setQueryData(['tasks', PROJECT], 'cached')
    client.setQueryData(['openspec-changes', PROJECT], 'cached')

    await renderWithClient(client, <Harness project={PROJECT} />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })

    expect(client.getQueryState(['tasks', PROJECT])?.isInvalidated).toBe(false)
    expect(client.getQueryState(['openspec-changes', PROJECT])?.isInvalidated).toBe(false)
    expect(useLiveModeStore.getState().lastSyncedAt).toBeNull()

    // Enabling without an active project also does nothing.
    await renderWithClient(client, <Harness project={undefined} />)
    await act(async () => {
      useLiveModeStore.getState().setEnabled(true)
      await vi.advanceTimersByTimeAsync(15_000)
    })
    expect(client.getQueryState(['tasks', PROJECT])?.isInvalidated).toBe(false)
    expect(useLiveModeStore.getState().lastSyncedAt).toBeNull()
  })

  it('immediately invalidates Beads and OpenSpec queries when toggled ON and ticks at intervalMs', async () => {
    const tasksSpy = vi.fn(async () => ['task-1'])
    const changesSpy = vi.fn(async () => ['change-1'])
    const progressSpy = vi.fn(async () => ['spec-1'])
    const otherSpy = vi.fn(async () => ['other'])

    function Observers() {
      useLiveRefresh(PROJECT)
      useQuery({ queryKey: ['tasks', PROJECT], queryFn: tasksSpy })
      useQuery({ queryKey: ['openspec-changes', PROJECT], queryFn: changesSpy })
      useQuery({ queryKey: ['openspec-progress', PROJECT], queryFn: progressSpy })
      useQuery({ queryKey: ['tasks', OTHER_PROJECT], queryFn: otherSpy })
      return null
    }

    await renderWithClient(client, <Observers />)
    // Initial mount fetches each query once.
    expect(tasksSpy).toHaveBeenCalledTimes(1)
    expect(changesSpy).toHaveBeenCalledTimes(1)
    expect(progressSpy).toHaveBeenCalledTimes(1)
    expect(otherSpy).toHaveBeenCalledTimes(1)

    // Toggle OFF -> ON triggers an immediate refresh.
    await act(async () => {
      useLiveModeStore.getState().toggle()
      await Promise.resolve()
    })

    expect(tasksSpy).toHaveBeenCalledTimes(2)
    expect(changesSpy).toHaveBeenCalledTimes(2)
    expect(progressSpy).toHaveBeenCalledTimes(2)
    expect(otherSpy).toHaveBeenCalledTimes(1)
    expect(useLiveModeStore.getState().lastSyncedAt).toBe(Date.now())

    // Next tick at 5s refreshes again.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })

    expect(tasksSpy).toHaveBeenCalledTimes(3)
    expect(changesSpy).toHaveBeenCalledTimes(3)
    expect(progressSpy).toHaveBeenCalledTimes(3)
    expect(otherSpy).toHaveBeenCalledTimes(1)

    // Changing cadence to 15s pauses ticks until 15s elapses.
    await act(async () => {
      useLiveModeStore.getState().setIntervalMs(15_000)
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(tasksSpy).toHaveBeenCalledTimes(3)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(tasksSpy).toHaveBeenCalledTimes(4)
  })

  it('skips an interval tick when queries are already fetching (overlap guard)', async () => {
    let resolvePending: ((value: string[]) => void) | null = null
    let callCount = 0
    const slowTasksSpy = vi.fn(() => {
      callCount += 1
      if (callCount === 2) {
        return new Promise<string[]>((resolve) => {
          resolvePending = resolve
        })
      }
      return Promise.resolve(['ok'])
    })

    function Observers() {
      useLiveRefresh(PROJECT)
      useQuery({ queryKey: ['tasks', PROJECT], queryFn: slowTasksSpy })
      return null
    }

    await renderWithClient(client, <Observers />)
    expect(slowTasksSpy).toHaveBeenCalledTimes(1)

    // Toggle ON starts call #2 which stays pending.
    await act(async () => {
      useLiveModeStore.getState().setEnabled(true)
      await Promise.resolve()
    })
    expect(slowTasksSpy).toHaveBeenCalledTimes(2)
    expect(client.isFetching()).toBeGreaterThan(0)

    // Advance across two intervals while call #2 is still in flight — both ticks must be skipped.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(slowTasksSpy).toHaveBeenCalledTimes(2)

    // Finish call #2, then advance one interval — next tick runs normally.
    await act(async () => {
      resolvePending?.(['done'])
      await Promise.resolve()
    })
    expect(client.isFetching()).toBe(0)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(slowTasksSpy).toHaveBeenCalledTimes(3)
  })

  it('pauses while hidden and immediately refreshes when visible again', async () => {
    const tasksSpy = vi.fn(async () => ['task-1'])

    function Observers() {
      useLiveRefresh(PROJECT)
      useQuery({ queryKey: ['tasks', PROJECT], queryFn: tasksSpy })
      return null
    }

    await renderWithClient(client, <Observers />)
    await act(async () => {
      useLiveModeStore.getState().setEnabled(true)
      await Promise.resolve()
    })
    expect(tasksSpy).toHaveBeenCalledTimes(2)
    expect(useLiveModeStore.getState().isPausedHidden).toBe(false)

    // Hide document — no ticks should run even after 20s.
    await act(async () => {
      setVisibilityState('hidden')
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(useLiveModeStore.getState().isPausedHidden).toBe(true)
    expect(tasksSpy).toHaveBeenCalledTimes(2)

    // Become visible again — refreshes immediately and resumes interval.
    await act(async () => {
      setVisibilityState('visible')
      await Promise.resolve()
    })
    expect(useLiveModeStore.getState().isPausedHidden).toBe(false)
    expect(tasksSpy).toHaveBeenCalledTimes(3)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(tasksSpy).toHaveBeenCalledTimes(4)
  })

  it('clears isPausedHidden when disabled while hidden', async () => {
    await renderWithClient(client, <Harness project={PROJECT} />)
    await act(async () => {
      useLiveModeStore.getState().setEnabled(true)
      setVisibilityState('hidden')
    })
    expect(useLiveModeStore.getState().isPausedHidden).toBe(true)

    await act(async () => {
      useLiveModeStore.getState().setEnabled(false)
    })
    expect(useLiveModeStore.getState().isPausedHidden).toBe(false)
  })

  it('stops polling and removes visibility listeners on unmount', async () => {
    const tasksSpy = vi.fn(async () => ['task-1'])

    function Observers() {
      useLiveRefresh(PROJECT)
      useQuery({ queryKey: ['tasks', PROJECT], queryFn: tasksSpy })
      return null
    }

    await renderWithClient(client, <Observers />)
    await act(async () => {
      useLiveModeStore.getState().setEnabled(true)
      await Promise.resolve()
    })
    expect(tasksSpy).toHaveBeenCalledTimes(2)

    await unmount()
    await act(async () => {
      setVisibilityState('hidden')
      setVisibilityState('visible')
      await vi.advanceTimersByTimeAsync(20_000)
    })
    expect(tasksSpy).toHaveBeenCalledTimes(2)
  })

  it('switches polling cleanly when activeProject changes and is not blocked by a hung fetch on the old project', async () => {
    let resolveOld: ((value: string[]) => void) | null = null
    let oldCalls = 0
    const oldSpy = vi.fn(() => {
      oldCalls += 1
      if (oldCalls === 2) {
        return new Promise<string[]>((resolve) => {
          resolveOld = resolve
        })
      }
      return Promise.resolve(['old'])
    })
    const newSpy = vi.fn(async () => ['new'])

    function Observers({ project }: { project: string }) {
      useLiveRefresh(project)
      useQuery({ queryKey: ['tasks', PROJECT], queryFn: oldSpy })
      useQuery({ queryKey: ['tasks', OTHER_PROJECT], queryFn: newSpy })
      return null
    }

    await renderWithClient(client, <Observers project={PROJECT} />)
    expect(oldSpy).toHaveBeenCalledTimes(1)
    expect(newSpy).toHaveBeenCalledTimes(1)

    // Enable Live Mode on PROJECT — starts hung fetch #2 on PROJECT.
    await act(async () => {
      useLiveModeStore.getState().setEnabled(true)
      await Promise.resolve()
    })
    expect(oldSpy).toHaveBeenCalledTimes(2)
    expect(useLiveModeStore.getState().lastSyncedAt).toBeNull()

    // Switch activeProject to OTHER_PROJECT while PROJECT fetch is still pending.
    await renderWithClient(client, <Observers project={OTHER_PROJECT} />)

    // Advance one interval: OTHER_PROJECT must still refresh even though PROJECT is hung.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(newSpy).toHaveBeenCalledTimes(2)
    expect(oldSpy).toHaveBeenCalledTimes(2)
    const syncedAtNew = useLiveModeStore.getState().lastSyncedAt
    expect(syncedAtNew).toBe(Date.now())

    // When the old hung fetch finally settles later, it must not overwrite lastSyncedAt.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
      resolveOld?.(['late'])
      await Promise.resolve()
    })
    expect(useLiveModeStore.getState().lastSyncedAt).toBe(syncedAtNew)
  })

  it('does not skip ticks when an unrelated non-project query is fetching', async () => {
    const tasksSpy = vi.fn(async () => ['task-1'])
    const pending: { resolve?: (value: string) => void } = {}

    function Observers() {
      useLiveRefresh(PROJECT)
      useQuery({ queryKey: ['tasks', PROJECT], queryFn: tasksSpy })
      useQuery({
        queryKey: ['ruflo-memory'],
        queryFn: () => new Promise<string>((resolve) => { pending.resolve = resolve }),
      })
      return null
    }

    await renderWithClient(client, <Observers />)
    expect(tasksSpy).toHaveBeenCalledTimes(1)
    expect(client.isFetching({ queryKey: ['ruflo-memory'] })).toBe(1)

    await act(async () => {
      useLiveModeStore.getState().setEnabled(true)
      await Promise.resolve()
    })
    expect(tasksSpy).toHaveBeenCalledTimes(2)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(tasksSpy).toHaveBeenCalledTimes(3)

    pending.resolve?.('done')
  })

  describe('with a backend that knows the revision', () => {
    const list = (revision: number, title = 'Berth') => ({ tasks: [{ id: 'x', title }], total_count: 1, revision })
    let revision: number
    const tasksSpy = vi.fn(async () => list(revision))
    const changesSpy = vi.fn(async () => ['change-1'])
    const readySpy = vi.fn(async () => ['x'])

    function Observers() {
      useLiveRefresh(PROJECT)
      useQuery({ queryKey: ['tasks', PROJECT], queryFn: tasksSpy })
      useQuery({ queryKey: ['ready', PROJECT], queryFn: readySpy })
      useQuery({ queryKey: ['openspec-changes', PROJECT], queryFn: changesSpy })
      return null
    }
    const round = () => act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    const readsOf = async (spy: typeof tasksSpy | typeof changesSpy | typeof readySpy, during: () => Promise<void>) => {
      const before = spy.mock.calls.length
      await during()
      return spy.mock.calls.length - before
    }

    beforeEach(async () => {
      revision = 3
      mockBackend({ handlers: { get_issue_revision: () => revision } })
      useLiveModeStore.getState().setEnabled(true)
      await renderWithClient(client, <Observers />)
      await round()
    })

    it('leaves the issue list alone while nothing changed, and refreshes what depends on time or files', async () => {
      expect(await readsOf(tasksSpy, round)).toBe(0)
      expect(await readsOf(changesSpy, round)).toBe(1)
      expect(await readsOf(readySpy, round)).toBe(1)
      expect(useLiveModeStore.getState().lastSyncedAt).toBe(Date.now())
    })

    it('loads the list when the revision moved', async () => {
      revision = 4
      expect(await readsOf(tasksSpy, round)).toBe(1)
      expect(await readsOf(tasksSpy, round)).toBe(0)
    })

    it('loads the list again when the last load failed or is outdated', async () => {
      tasksSpy.mockRejectedValueOnce(new Error('offline'))
      revision = 4
      await round()
      expect(client.getQueryState(['tasks', PROJECT])?.status).toBe('error')
      expect(await readsOf(tasksSpy, round)).toBe(1)

      await client.invalidateQueries({ queryKey: ['tasks', PROJECT], refetchType: 'none' })
      expect(await readsOf(tasksSpy, round)).toBe(1)
    })

    it('loads the list again after values were shown that the backend may not have', async () => {
      await act(() => showValues(client, PROJECT, [{ id: 'x', title: 'Not saved' }]))
      expect(client.getQueryData(['tasks', PROJECT])).toMatchObject({ tasks: [{ title: 'Not saved' }] })
      expect(await readsOf(tasksSpy, round)).toBe(1)
      expect(client.getQueryData(['tasks', PROJECT])).toEqual(list(3))
    })
  })

  it('clears isPausedHidden when unmounted while hidden', async () => {
    await renderWithClient(client, <Harness project={PROJECT} />)
    await act(async () => {
      useLiveModeStore.getState().setEnabled(true)
      setVisibilityState('hidden')
    })
    expect(useLiveModeStore.getState().isPausedHidden).toBe(true)

    await unmount()
    expect(useLiveModeStore.getState().isPausedHidden).toBe(false)
  })
})
