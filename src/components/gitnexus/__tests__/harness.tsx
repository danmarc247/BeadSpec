import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { vi } from 'vitest'
import type { GitnexusError, GitnexusStatus } from '../../../bindings'
import { HashStateProvider } from '../../../contexts/HashStateContext'
import { useProjectStore } from '../../../hooks/useProject'
import { loadAllParts } from '../../onDemand'
import { AppTooltipProvider } from '../../ui/Tooltip'

export const PROJECT = '/work/app'

/** What the Rust commands return for recorded CLI output; a Rust test keeps these files true. */
export function fixture<T>(name: string): T {
  const path = join(process.cwd(), 'src-tauri/tests/fixtures/gitnexus/ui', `${name}.json`)
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

export function gitnexusStatus(patch: Partial<GitnexusStatus> = {}): GitnexusStatus {
  return {
    state: 'fresh',
    repo_root: PROJECT,
    worktree: false,
    indexed_at: '2026-12-20T10:00:00.000Z',
    commits_behind: 0,
    symbols: 3123,
    flows: 300,
    files: null,
    analyzing: false,
    analyzing_seconds: null,
    analyze_error: null,
    ...patch,
  }
}

export function gitnexusError(kind: GitnexusError['kind'], message = 'message from GitNexus'): GitnexusError {
  return { kind, message }
}

type Args = Record<string, unknown>
type Handler = (args: Args) => unknown

let root: Root | undefined
let host: HTMLDivElement

/** Render inside the app's providers, with the Tauri side answered by `handlers`. */
export async function renderApp(ui: ReactNode, handlers: Record<string, Handler>, { width = 400 } = {}) {
  const calls: { command: string; args: Args }[] = []
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  // The virtual list only renders rows that fit in a measured container.
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(800)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(800)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} })
  mockWindows('main')
  mockIPC((command, payload) => {
    const args = (payload ?? {}) as Args
    calls.push({ command, args })
    if (!(command in handlers)) return null
    return handlers[command](args)
  }, { shouldMockEvents: true })
  useProjectStore.setState({ activeProject: PROJECT })

  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await loadAllParts()
  const client = new QueryClient()
  await act(async () => {
    root!.render(
      <QueryClientProvider client={client}>
        <AppTooltipProvider>
          <HashStateProvider>{ui}</HashStateProvider>
        </AppTooltipProvider>
      </QueryClientProvider>,
    )
  })
  await settle()
  return { calls, host, argsOf: (command: string) => calls.filter(call => call.command === command).map(call => call.args) }
}

export async function settle() {
  for (let i = 0; i < 4; i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
  }
}

export async function cleanup() {
  await act(async () => root?.unmount())
  root = undefined
  clearMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
  window.location.hash = ''
}

export function button(name: string | RegExp): HTMLButtonElement {
  const found = queryButton(name)
  if (!found) throw new Error(`No button ${String(name)} in: ${document.body.textContent}`)
  return found
}

export function queryButton(name: string | RegExp): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find(element => {
    const label = element.getAttribute('aria-label') ?? element.textContent ?? ''
    return typeof name === 'string' ? label.trim() === name : name.test(label)
  })
}

export async function click(element: HTMLElement) {
  await act(async () => element.click())
  await settle()
}
