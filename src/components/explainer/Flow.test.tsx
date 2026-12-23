// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Flow, FlowLine } from './Flow'

let root: Root
let host: HTMLElement
let report: (visible: boolean) => void

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      report = visible => act(() => callback([{ isIntersecting: visible }]))
    }
    observe() {}
    disconnect() {}
  })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  act(() => root.render(
    <Flow>
      <button>Part</button><button>Other part</button>
      <FlowLine step={0} /><FlowLine step={1} direction="back" /><FlowLine step={2} direction="both" />
    </Flow>,
  ))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  setHidden(false)
  vi.unstubAllGlobals()
})

const dots = () => [...host.querySelectorAll<HTMLElement>('.flow-dot')]
// jsdom has no AnimationEvent, so React listens for the old name of the event there.
const finish = () => act(() => { for (const dot of dots()) dot.dispatchEvent(new Event('webkitAnimationEnd', { bubbles: true })) })
const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
}
const enter = () => act(() => { host.firstElementChild!.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })) })

describe('the movement along the arrows', () => {
  it('runs once when the picture comes into view, in the order of the steps', () => {
    expect(dots()).toEqual([])
    report(true)
    expect(dots().map(dot => [dot.dataset.way, dot.style.getPropertyValue('--flow-step')])).toEqual([
      ['forward', '0'], ['back', '1'], ['forward', '2'], ['back', '2'],
    ])
    finish()
    expect(dots()).toEqual([])
  })

  it('stops out of view and in a hidden window', () => {
    report(true)
    report(false)
    expect(dots()).toEqual([])
    report(true)
    expect(dots()).toHaveLength(4)
    setHidden(true)
    expect(dots()).toEqual([])
    enter()
    expect(dots()).toEqual([])
  })

  it('runs again on hover, but does not start over while it runs', () => {
    report(true)
    const first = dots()
    enter()
    expect(dots()).toEqual(first)
    finish()
    expect(dots()).toEqual([])
    enter()
    expect(dots()).toHaveLength(4)
  })

  it('runs again when the focus enters, not when it moves inside', () => {
    report(true)
    finish()
    const [part, other] = host.querySelectorAll('button')
    act(() => part.focus())
    expect(dots()).toHaveLength(4)
    finish()
    act(() => other.focus())
    expect(dots()).toEqual([])
  })

  it('draws the heads of the arrows without any movement, and hides them from screen readers', () => {
    const lines = [...host.querySelectorAll('[data-flow]')]
    expect(lines.map(line => line.querySelectorAll('.flow-head').length)).toEqual([1, 1, 2])
    expect(lines.every(line => line.getAttribute('aria-hidden') === 'true')).toBe(true)
  })
})
