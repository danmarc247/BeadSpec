// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { focusManager } from '@tanstack/react-query'
import { PROJECT, closeApp, renderApp } from '../../test/app'

// The whole app takes real time to start, so only the later intervals are fake.
let reads: number
let answer: () => unknown
const start = ({ project = PROJECT, ...options }: { project?: string; settings?: Record<string, unknown> } = {}) => renderApp({
  project,
  hash: { view: 'activity' },
  ...options,
  handlers: {
    connect_project: () => ({ project_path: project, project_id: 'p1', name: 'harbor', prefix: 'harbor', compatible: true, schema_message: '' }),
    ruflo_version_probe: () => 'ruflo v3.88.1',
    list_recent_events: () => [],
    read_ruflo_events: () => { reads += 1; return answer() },
  },
})
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

beforeEach(() => {
  reads = 0
  answer = () => null
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
})
afterEach(async () => {
  focusManager.setFocused(undefined)
  await closeApp()
  vi.useRealTimers()
})

it('looks for Ruflo events every 30 seconds, and stops with the view', async () => {
  const app = await start()
  expect(reads).toBe(1)
  expect(app.calls.find(call => call.command === 'read_ruflo_events')?.args).toEqual({ projectPath: PROJECT })
  await pass(20_000)
  expect(reads).toBe(1)
  await pass(11_000)
  expect(reads).toBe(2)
  await closeApp()
  await pass(120_000)
  expect(reads).toBe(2)
})

it('never runs two checks at once', async () => {
  answer = () => new Promise(() => {})
  await start()
  await pass(120_000)
  expect(reads).toBe(1)
})

it('does nothing while Ruflo is off, or for an SSH project', async () => {
  await start({ settings: { features: { openspec: true, ruflo: false } } })
  await pass(60_000)
  expect(reads).toBe(0)
  await closeApp()
  await start({ project: 'ssh://dev-box/srv/harbor' })
  await pass(60_000)
  expect(reads).toBe(0)
})
