import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'

// Node has its own `localStorage`, which hides the one from jsdom.
declare global { var jsdom: { window: Window } | undefined }
if (globalThis.jsdom) Object.defineProperty(globalThis, 'localStorage', { value: globalThis.jsdom.window.localStorage, configurable: true })

/**
 * Renders real components in jsdom with a real query client.
 * Only the Tauri IPC boundary is replaced. Test files need `@vitest-environment jsdom`.
 */
export interface RenderedApp {
  host: HTMLElement
  client: QueryClient
  rerender: (node: ReactNode) => Promise<void>
  unmount: () => Promise<void>
}

type Handler = (args: Record<string, unknown>) => unknown

export interface IpcCall { command: string; args: Record<string, unknown> }

/** Answers commands from `handlers`. A handler that throws a string acts like a Rust `Err(String)`. */
export function mockCommands(handlers: Record<string, Handler>): IpcCall[] {
  const calls: IpcCall[] = []
  mockIPC((command, payload) => {
    const args = (payload ?? {}) as Record<string, unknown>
    calls.push({ command, args })
    const handler = handlers[command]
    if (!handler) throw `unmocked command: ${command}`
    return handler(args)
  }, { shouldMockEvents: true })
  return calls
}

let mounted: RenderedApp[] = []

export async function renderApp(node: ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false } } })): Promise<RenderedApp> {
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const host = document.createElement('div')
  document.body.append(host)
  const root: Root = createRoot(host)
  const wrap = (child: ReactNode) => (
    <QueryClientProvider client={client}>
      <TooltipPrimitive.Provider>{child}</TooltipPrimitive.Provider>
    </QueryClientProvider>
  )
  await act(async () => root.render(wrap(node)))
  let live = true
  const app: RenderedApp = {
    host,
    client,
    rerender: next => act(async () => root.render(wrap(next))),
    unmount: async () => {
      if (!live) return
      live = false
      await act(async () => root.unmount())
      host.remove()
    },
  }
  mounted.push(app)
  return app
}

export async function cleanupApps() {
  for (const app of mounted) {
    await app.unmount()
    app.client.clear()
  }
  mounted = []
  clearMocks()
  document.body.replaceChildren()
}

/** Lets pending promises, query notifications and zero-delay timers run. */
export function settle() {
  return act(async () => {
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0))
  })
}

/** Finds a button by its accessible name. Portalled content is included. */
export function button(name: string | RegExp): HTMLElement {
  const match = findButton(name)
  if (!match) throw new Error(`No button named ${name}. Buttons: ${buttons().map(accessibleName).join(' | ')}`)
  return match
}

export function findButton(name: string | RegExp): HTMLElement | undefined {
  return buttons().find(el => {
    const label = accessibleName(el)
    return typeof name === 'string' ? label === name : name.test(label)
  })
}

const buttons = () => [...document.querySelectorAll<HTMLElement>('button, [role="button"], [role="link"]')]
const accessibleName = (el: Element) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim()

export async function click(target: Element) {
  await act(async () => { target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  await settle()
}

/** Changes a text area the way a browser does: new value, then an input event React can see. */
export async function type(field: HTMLTextAreaElement | HTMLInputElement, value: string) {
  await act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!
    setValue.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/** The input with this label. */
export function field<T extends HTMLElement = HTMLInputElement>(label: string): T {
  const names = [...document.querySelectorAll('label')]
  const found = names.find(element => element.textContent === label)?.control
  if (!found) throw new Error(`No field ${label}. Fields: ${names.map(element => element.textContent).join(' | ')}`)
  return found as T
}

export async function pick(select: HTMLSelectElement, value: string) {
  if (![...select.options].some(option => option.value === value)) throw new Error(`No option ${value}`)
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

export async function press(target: Element, key: string, init: KeyboardEventInit = {}) {
  await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })) })
  await settle()
}

export async function blur(target: HTMLElement) {
  await act(async () => target.blur())
  await settle()
}

export function textarea(root: ParentNode = document): HTMLTextAreaElement {
  const el = root.querySelector('textarea')
  if (!el) throw new Error('No text area on screen')
  return el
}
