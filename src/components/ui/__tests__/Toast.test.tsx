// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanUp, mockBackend, render } from '../../../test/render'
import { ToastContainer } from '../Toast'
import { TOAST_EXIT_MS, useToastStore } from '../../../stores/toasts'

const region = () => document.querySelector<HTMLElement>('[role=status]')!
const toasts = () => [...document.querySelectorAll<HTMLElement>('[data-toast]')]
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const add = (toast: Parameters<ReturnType<typeof useToastStore.getState>['add']>[0]) =>
  act(async () => useToastStore.getState().add(toast))
const gone = 5_000 + TOAST_EXIT_MS

beforeEach(async () => {
  mockBackend()
  vi.useFakeTimers()
  useToastStore.setState({ toasts: [] })
  await render(<ToastContainer />)
})
afterEach(async () => {
  await pass(60_000)
  await cleanUp()
})

describe('toasts', () => {
  it('announces politely from a region that exists before the first message', async () => {
    expect(region().getAttribute('aria-live')).toBe('polite')
    expect(region().textContent).toBe('')
    const before = document.activeElement
    await add({ message: 'Saved' })
    expect(region().textContent).toContain('Saved')
    expect(document.querySelectorAll('[role=status]')).toHaveLength(1)
    expect(document.activeElement).toBe(before)
  })

  it('goes away after its time', async () => {
    await add({ message: 'Saved' })
    await pass(4_900)
    expect(toasts()).toHaveLength(1)
    await pass(gone - 4_900)
    expect(toasts()).toHaveLength(0)
  })

  it('waits while the pointer is on it or it has the focus, then gives time to read on', async () => {
    await add({ message: 'Saved' })
    await pass(4_000)
    await act(async () => { toasts()[0].dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    await pass(60_000)
    expect(toasts()).toHaveLength(1)
    const dismiss = toasts()[0].querySelector<HTMLElement>('[aria-label="Dismiss notification"]')!
    await act(async () => { dismiss.focus() })
    await act(async () => { toasts()[0].dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })) })
    await pass(60_000)
    expect(toasts()).toHaveLength(1)
    await act(async () => { dismiss.blur() })
    await pass(gone - 100)
    expect(toasts()).toHaveLength(1)
    await pass(200)
    expect(toasts()).toHaveLength(0)
  })

  it('replaces the message with the same key and starts its time again', async () => {
    const first = await add({ message: 'One', key: 'finished' })
    await add({ message: 'Other' })
    await pass(4_000)
    const element = toasts()[0]
    expect(await add({ message: 'Two', detail: 'More about it', key: 'finished' })).toBe(first)
    expect(toasts()).toHaveLength(2)
    expect(toasts()[0]).toBe(element)
    expect(element.textContent).toContain('TwoMore about it')
    await pass(gone - 4_000)
    expect(toasts().map(toast => toast.textContent)).toEqual([expect.stringContaining('Two')])
  })

  it('runs its action and closes', async () => {
    const onClick = vi.fn()
    await add({ message: 'One', action: { label: 'Open', onClick } })
    const open = [...toasts()[0].querySelectorAll('button')].find(button => button.textContent === 'Open')!
    await act(async () => { open.click() })
    expect(onClick).toHaveBeenCalledTimes(1)
    await pass(TOAST_EXIT_MS)
    expect(toasts()).toHaveLength(0)
  })
})
