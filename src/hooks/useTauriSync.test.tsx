// @vitest-environment jsdom
import { act } from 'react'
import { emit } from '@tauri-apps/api/event'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanUp, mockBackend, render } from '../test/render'
import { useTauriSync } from './useTauriSync'

const HARBOR = '/projects/harbor'
const TIDEPOOL = '/projects/tidepool'

/** How long the backend takes for a list. */
let latency = 0
/** The change that the backend knows, and the one that is on screen. */
let current = 0
let shown: number | undefined
let reads: string[]
let running: number
let mostAtOnce: number
let client: QueryClient

function Views({ project }: { project: string }) {
  useTauriSync(project)
  shown = useQuery({
    queryKey: ['tasks', project],
    queryFn: async () => {
      reads.push(project)
      mostAtOnce = Math.max(mostAtOnce, ++running)
      const answer = current
      await new Promise(resolve => setTimeout(resolve, latency))
      running--
      return answer
    },
    staleTime: 30_000,
  }).data
  return null
}

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const open = async (project: string) => {
  await render(<QueryClientProvider client={client}><Views project={project} /></QueryClientProvider>)
  await pass(latency + 10)
}
const change = async (project = HARBOR, ids = ['x']) => {
  current++
  await act(() => emit('tasks_changed', { project, task_ids: ids }))
}
const setVisibility = (state: DocumentVisibilityState) => act(async () => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
})

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  mockBackend({})
  client = new QueryClient()
  ;[latency, current, shown, reads, running, mostAtOnce] = [150, 0, undefined, [], 0, 0]
  await open(HARBOR)
  reads.length = 0
  mostAtOnce = 0
})
afterEach(async () => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  client.clear()
  await cleanUp()
})

describe('changes that the backend reports', () => {
  it('loads once for changes that come together', async () => {
    for (let i = 0; i < 5; i++) await change()
    await pass(500)
    expect(reads).toHaveLength(1)
    expect(shown).toBe(5)
  })

  it('shows progress during a long burst, one load at a time, and ends with the last change', async () => {
    let firstAt = 0
    for (let i = 1; i <= 60; i++) {
      await change()
      await pass(100)
      if (shown && !firstAt) firstAt = i * 100
    }
    expect(firstAt).toBeGreaterThan(0)
    expect(firstAt).toBeLessThanOrEqual(1_400)
    await pass(2_000)
    expect(shown).toBe(60)
    expect(mostAtOnce).toBe(1)
    expect(reads.length).toBeLessThan(10)
  })

  it('loads once more when something changed during a load', async () => {
    latency = 2_000
    await change()
    await pass(300)
    expect(reads).toHaveLength(1)
    await change()
    await change()
    await pass(1_500)
    expect(reads).toHaveLength(1)
    await pass(3_000)
    expect(reads).toHaveLength(2)
    expect(shown).toBe(3)
  })

  it('only remembers changes while the window is hidden', async () => {
    await setVisibility('hidden')
    await change()
    await pass(5_000)
    expect(reads).toEqual([])
    await setVisibility('visible')
    await pass(200)
    expect(reads).toHaveLength(1)
    expect(shown).toBe(1)
  })

  it('keeps every id, also next to a change without ids', async () => {
    const keys = ['a', 'b', 'c'].map(id => ['trace-commits', HARBOR, { kind: 'issue', id }])
    for (const key of keys) client.setQueryData(key, [])
    await change(HARBOR, ['a'])
    await change(HARBOR, [])
    await change(HARBOR, ['b'])
    await pass(500)
    expect(keys.map(key => client.getQueryState(key)?.isInvalidated)).toEqual([true, true, false])
  })

  it('does not reload for a project that was left, but loads its change on the way back', async () => {
    await change()
    await open(TIDEPOOL)
    reads.length = 0
    await change(HARBOR)
    await pass(2_000)
    expect(reads).toEqual([])
    await open(HARBOR)
    await pass(200)
    expect(reads).toEqual([HARBOR])
    expect(shown).toBe(2)
  })
})
