// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buildDemoProgressOverview } from '../demo/progress'
import { parseOptions } from '../demo/options'
import { DemoProject } from '../demo/project'
import { cleanUp, mockBackend, render } from '../test/render'
import { useProgress } from './useProgress'

const NOW = Date.parse('2026-12-23T14:00:00Z')
const MINUTE = 60_000

function View() {
  const { data } = useProgress('/projects/harbor')
  return <p>{data?.revision}</p>
}

beforeEach(() => { vi.useFakeTimers({ now: NOW }) })
afterEach(cleanUp)

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

it('reads the states again when work that was put off can go on', async () => {
  const options = parseOptions(new URLSearchParams())
  const empty = buildDemoProgressOverview(options, new DemoProject(options), [NOW - MINUTE, NOW])
  const returns = [NOW + 10 * MINUTE, NOW + 60 * 24 * 60 * MINUTE]
  let requests = 0
  let fails = false
  mockBackend({
    handlers: {
      get_progress_overview: () => {
        requests++
        if (fails) throw 'database is locked'
        return { ...empty, next_return_ms: returns.find(at => at > Date.now()) ?? null }
      },
    },
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await render(<QueryClientProvider client={client}><View /></QueryClientProvider>, { parts: false })
  await pass(9 * MINUTE)
  expect(requests).toBe(1)
  await pass(2 * MINUTE)
  expect(requests).toBe(2)
  await pass(60 * MINUTE)
  expect(requests, 'the next one is weeks away').toBe(2)

  // A request that fails is not sent again and again.
  fails = true
  vi.setSystemTime(returns[1])
  await pass(10 * MINUTE)
  expect(requests).toBe(3)
})
