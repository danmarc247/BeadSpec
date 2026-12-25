import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { vi } from 'vitest'
import { loadAllParts } from '../components/onDemand'
import { TooltipConfigContext } from '../components/ui/tooltipConfig'
import { resetStoreCache } from '../lib/storeCache'

// Helpers for component tests. Use them with `// @vitest-environment jsdom`.

type Handlers = Record<string, (args: Record<string, unknown>) => unknown>

let root: Root | undefined

/**
 * Stand-in for the desktop side. `stored` is what the settings files hold; commands
 * reply through `handlers` and fail like in Rust, by throwing a string.
 */
export function mockBackend({ stored = {}, handlers = {} }: { stored?: Record<string, unknown>; handlers?: Handlers } = {}) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  // Virtual lists render nothing without a size. They read the client size of the
  // scrolling element and the offset size of the rows.
  for (const [name, size] of [['clientHeight', 900], ['clientWidth', 600], ['offsetHeight', 900], ['offsetWidth', 600]] as const) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => size })
  }
  HTMLElement.prototype.scrollTo = () => {}
  HTMLElement.prototype.scrollIntoView = () => {}

  const store: Handlers = {
    'plugin:store|load': () => 1,
    'plugin:store|get': ({ key }) => [stored[String(key)] ?? null, String(key) in stored],
    'plugin:store|set': ({ key, value }) => { stored[String(key)] = value },
    'plugin:store|save': () => null,
  }
  mockWindows('main')
  mockIPC((command, args) => {
    const handler = handlers[command] ?? store[command]
    if (!handler) throw `${command} is not mocked`
    return handler(args as Record<string, unknown>)
  }, { shouldMockEvents: true })
  return stored
}

/** `parts: false` leaves the code that is loaded on demand unloaded. */
export async function render(ui: ReactNode, { parts = true } = {}) {
  if (!root) {
    document.body.innerHTML = '<div id="root"></div>'
    root = createRoot(document.getElementById('root')!)
  }
  if (parts) await loadAllParts()
  await act(async () => {
    root!.render(<TooltipConfigContext.Provider value={{ enabled: false, delayMs: 0 }}>{ui}</TooltipConfigContext.Provider>)
  })
}

export async function unmount() {
  await act(async () => { root?.unmount() })
  root = undefined
}

export async function cleanUp() {
  await unmount()
  resetStoreCache()
  clearMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
}

/** Let time pass, including the updates it causes. */
export const wait = (ms = 0) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })

const nameOf = (element: Element) => {
  const labels = element instanceof HTMLInputElement ? [...(element.labels ?? [])].map(label => label.textContent) : []
  return (element.getAttribute('aria-label') ?? (labels.join(' ') || element.textContent) ?? '').trim()
}

export function findAll<E extends HTMLElement = HTMLElement>(selector: string, name: string | RegExp): E[] {
  return [...document.querySelectorAll<E>(selector)]
    .filter(element => typeof name === 'string' ? nameOf(element) === name : name.test(nameOf(element)))
}

/** The element with this accessible name. Throws with the text of the page if it is missing. */
export function find<E extends HTMLElement = HTMLElement>(selector: string, name: string | RegExp): E {
  const [element] = findAll<E>(selector, name)
  if (!element) throw new Error(`No ${selector} named ${String(name)} in: ${document.body.textContent}`)
  return element
}

export async function click(element: HTMLElement) {
  await act(async () => {
    element.focus()
    element.click()
  })
}

export async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    // React watches the value property, so set it the way the browser does.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** Press a key on the focused element. */
export async function press(key: string) {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}
