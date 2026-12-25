// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanUp, click, find, mockBackend, render, wait } from '../test/render'
import { ErrorBoundary } from './ErrorBoundary'
import { loadPartsWhenIdle, onDemand } from './onDemand'

afterEach(cleanUp)

function Counter() {
  const [count, setCount] = useState(0)
  return <button onClick={() => setCount(count + 1)}>Count {count}</button>
}

it('shows the fallback until the part is loaded, and nothing in between afterwards', async () => {
  mockBackend()
  let arrive = () => {}
  const load = vi.fn(() => new Promise<typeof Counter>(resolve => { arrive = () => resolve(() => <Counter />) }))
  const Part = onDemand(load, { fallback: 'One moment' })

  await render(<Part />, { parts: false })
  expect(document.body.textContent).toBe('One moment')
  arrive()
  await wait()
  expect(document.body.textContent).toBe('Count 0')

  await render(<Part key="again" />, { parts: false })
  expect(document.body.textContent).toBe('Count 0')
  expect(load).toHaveBeenCalledTimes(1)
})

it('loads a dialog when it is first wanted, and keeps it with its state', async () => {
  mockBackend()
  const load = vi.fn(async () => Counter)
  let isOpen = false
  const Part = onDemand(load, { useWanted: () => isOpen })

  await render(<Part />, { parts: false })
  expect(load).not.toHaveBeenCalled()
  isOpen = true
  await render(<Part />, { parts: false })
  await wait()
  await click(find('button', 'Count 0'))
  isOpen = false
  await render(<Part />, { parts: false })
  expect(document.body.textContent).toBe('Count 1')
})

it('says when a part cannot be loaded, and tries again on request', async () => {
  mockBackend()
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  const load = vi.fn(async () => Counter).mockRejectedValueOnce(new Error('file is missing'))
  const Part = onDemand(load)

  await render(<ErrorBoundary><Part /></ErrorBoundary>, { parts: false })
  await wait()
  expect(document.body.textContent).toContain('file is missing')
  await click(find('button', 'Reset'))
  await wait()
  expect(document.body.textContent).toBe('Count 0')
  quiet.mockRestore()
})

it('loads the parts ahead of time after startup settles', async () => {
  vi.useFakeTimers()
  mockBackend()
  const load = vi.fn(async () => Counter)
  onDemand(load)
  const stop = loadPartsWhenIdle()
  // Does not fire aggressively at 50ms on WebKit (no requestIdleCallback).
  await vi.advanceTimersByTimeAsync(100)
  expect(load).not.toHaveBeenCalled()
  // Fires once the deferred idle fallback window and subsequent chunk pacing elapse.
  await vi.advanceTimersByTimeAsync(2500)
  expect(load).toHaveBeenCalled()
  stop()
})
