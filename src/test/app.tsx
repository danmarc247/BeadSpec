import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { vi } from 'vitest'
import type { ReadyIssue, Task, TaskDetail, TaskLink, WorkspaceContext } from '../bindings'
import type { PersistedModuleSettings } from '../stores/moduleSettings'
import { parseOptions } from '../demo/options'
import { buildDemoProgressOverview } from '../demo/progress'
import { DemoProject } from '../demo/project'
import harbor from './fixtures/harbor.json'

/** Recorded issues of a small project; see frontend_fixture_is_what_the_commands_return in read.rs. */
export const HARBOR: { tasks: Task[]; ready: ReadyIssue[] } = harbor
export const PROJECT = '/projects/harbor'

type Handler = (args: Record<string, unknown>) => unknown
export type Handlers = Record<string, Handler>

export interface AppOptions {
  /** Replies per command, in place of the default ones. Throw a string to fail like Rust does. */
  handlers?: Handlers
  /** Use the same command fixtures for a browser session. */
  browser?: boolean
  hash?: object
  project?: string | null
  tasks?: Task[]
  workspace?: WorkspaceContext | null
  /** Contents of layout.json and app.json at start. */
  stored?: Record<string, unknown>
  settings?: Record<string, unknown>
  /** Module switches as saved by an earlier session. */
  modules?: Partial<PersistedModuleSettings>
  /** Other contents of localStorage at start. */
  local?: Record<string, string>
  /** Which issue holds up which others. */
  blocks?: Record<string, string[]>
}

let root: Root | undefined

/** Browser parts that jsdom does not have. */
function installBrowser() {
  class NoObserver { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', NoObserver)
  vi.stubGlobal('IntersectionObserver', NoObserver)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  const items = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value) },
    removeItem: (key: string) => { items.delete(key) },
  })
  // The list is virtual: without a size it would show no rows. It reads the client size of the
  // scrolling element and the offset size of the rows.
  for (const [name, size] of [['clientHeight', 900], ['clientWidth', 600], ['offsetHeight', 900], ['offsetWidth', 600]] as const) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => size })
  }
  // The graph library reads the window from the events it gets.
  Object.defineProperty(UIEvent.prototype, 'view', { configurable: true, get: () => window })
  HTMLElement.prototype.scrollIntoView = () => {}
  HTMLElement.prototype.scrollTo = () => {}
}

export function detailOf(task: Task): TaskDetail {
  const { worker_provenance: _worker, is_system: _system, ...shared } = task
  return {
    ...shared, description: null, design: null, acceptance_criteria: null, notes: null, defer_until: null, estimated_minutes: null,
    external_ref: null, parent: null, dependencies: [], dependents: [], links: [],
  }
}

/**
 * Start the whole app against a mocked Tauri backend. Modules are loaded afresh, so
 * stores and caches never leak from one test into the next.
 */
export async function renderApp(options: AppOptions = {}) {
  installBrowser()
  vi.resetModules()
  document.body.innerHTML = '<div id="root"></div>'
  window.history.replaceState(null, '', options.hash ? '#' + encodeURIComponent(JSON.stringify(options.hash)) : '/')

  const project = options.project === undefined ? PROJECT : options.project
  const tasks = options.tasks ?? HARBOR.tasks
  const stored: Record<string, unknown> = { 'last-active-project': project, ...options.stored }
  stored.settings = {
    advancedMode: true,
    ...((stored.settings as Record<string, unknown> | undefined) ?? {}),
    ...((options.settings as Record<string, unknown> | undefined) ?? {}),
  }
  if (options.modules) window.localStorage.setItem('beadspec:module-settings', JSON.stringify(options.modules))
  for (const [key, value] of Object.entries(options.local ?? {})) window.localStorage.setItem(key, value)
  const calls: Array<{ command: string; args: Record<string, unknown> }> = []
  const meta = { project_path: PROJECT, project_id: 'p1', name: 'harbor', prefix: 'harbor', compatible: true, schema_message: '' }

  const blocks = Object.entries(options.blocks ?? {}).flatMap(([from, others]) => others.map(to => ({ from, to })))
  const linksOf = (id: string): TaskLink[] => [
    ...blocks.filter(edge => edge.to === id).map(edge => ({ id: edge.from, kind: 'blocks', outgoing: true })),
    ...blocks.filter(edge => edge.from === id).map(edge => ({ id: edge.to, kind: 'blocks', outgoing: false })),
  ]
  const neighbours = (id: string, outgoing: boolean) => linksOf(id).filter(link => link.outgoing === outgoing).map(link => link.id)

  const defaults: Handlers = {
    connect_project: () => meta,
    get_workspace_context: () => options.workspace ?? null,
    list_projects: () => [meta],
    list_tasks: () => ({ tasks, total_count: tasks.length, revision: 1 }),
    list_ready_issues: () => HARBOR.ready,
    get_task: ({ issueId }) => {
      const task = tasks.find(t => t.id === issueId)
      if (!task) throw 'not found'
      return { ...detailOf(task), dependencies: neighbours(task.id, true), dependents: neighbours(task.id, false) }
    },
    get_task_summaries: ({ ids }) => {
      const wanted = Array.isArray(ids) ? ids.map(String) : []
      const found = []
      const missing = []
      for (const id of wanted) {
        const task = tasks.find(t => t.id === id)
        if (!task) { missing.push(id); continue }
        found.push({
          id: task.id,
          title: task.title,
          status: task.status,
          priority: task.priority,
          task_type: task.task_type,
          dependencies: neighbours(task.id, true),
          dependents: neighbours(task.id, false),
          links: linksOf(task.id),
        })
      }
      return { revision: 1, tasks: found, missing }
    },
    get_issue_revision: () => 1,
    search_tasks: ({ query }) => tasks.filter(t => t.title.toLowerCase().includes(String(query).toLowerCase())),
    find_similar_issues: () => [],
    get_git_refs_for_issue: () => ({ commits: [], branches: [], diff: '' }),
    get_task_history: () => [],
    list_undo: () => [],
    list_changes: () => [],
    list_change_summaries: () => ({ revision: 1, beads_error: null, changes: [] }),
    get_needs_you: () => ({ items: [], put_off: [], waiting_total: 0, revision: 1 }),
    list_replies: () => ({ items: [], unchecked: 0 }),
    list_waiting_work: () => [],
    get_unseen_issues: () => ({ issues: [], visit: null }),
    get_unseen_plans: () => [],
    note_visit: () => false,
    get_progress_overview: (() => {
      const demoOptions = parseOptions(new URLSearchParams())
      const demoProject = new DemoProject(demoOptions)
      let snapshot: ReturnType<typeof buildDemoProgressOverview> | null = null
      let elapsed = 12
      return ({ slotStarts }) => {
        // Real backend timestamps stay fixed when no issues changed; only elapsed_ms varies per call.
        snapshot ??= buildDemoProgressOverview(
          demoOptions,
          demoProject,
          Array.isArray(slotStarts) ? (slotStarts as number[]) : [],
        )
        return { ...snapshot, elapsed_ms: elapsed++ }
      }
    })(),
    bd_orphans: () => '[]',
    get_dolt_sync_status: () => ({ has_remote: false, remote_name: null, summary: 'No Dolt remote configured.', raw_output: '' }),
    list_merged_orphans: () => [],
    get_gas_city_context: () => ({ project_path: PROJECT, remote: false, role: 'none', matches: [], problems: [] }),
    get_shortcut_status: () => ({ shortcut: 'CmdOrCtrl+Shift+N', available: true }),
    get_diagnostics_report: () => ({ app_version: '0.5.0', os: 'linux', arch: 'x86_64', log_lines: [] }),
    open_log_folder: () => null,
    'plugin:store|load': () => 1,
    'plugin:store|get': ({ key }) => {
      const value = stored[String(key)]
      return [value ?? null, value !== undefined]
    },
    'plugin:store|set': ({ key, value }) => { stored[String(key)] = value },
    'plugin:store|delete': ({ key }) => { delete stored[String(key)] },
    'plugin:store|save': () => null,
  }

  mockWindows('main')
  const dispatch = (command: string, payload: unknown) => {
    const args = (payload ?? {}) as Record<string, unknown>
    calls.push({ command, args })
    const handler = options.handlers?.[command] ?? defaults[command]
    if (handler) return handler(args)
    throw `${command} is not available in this test`
  }
  mockIPC(dispatch, { shouldMockEvents: true })
  if (options.browser) {
    const transport = await import('../lib/ipcTransport')
    vi.spyOn(transport, 'isWebCompanionBrowser').mockReturnValue(true)
    vi.spyOn(transport, 'getWebCompanionToken').mockReturnValue('reader')
    vi.spyOn(transport, 'subscribeWebCompanionEvents').mockImplementation((_event, state) => {
      state?.('live')
      return () => {}
    })
    vi.spyOn(transport, 'invokeWeb').mockImplementation(async <T,>(command: string, args?: Record<string, unknown>) => {
      return await dispatch(command, args) as T
    })
  }

  const { default: App } = await import('../App')
  // In the app these arrive one by one after the start.
  await (await import('../components/onDemand')).loadAllParts()
  await act(async () => {
    root = createRoot(document.getElementById('root')!)
    root.render(<App />)
  })
  await settle()

  const { useWorkspaceStore, activeTabId } = await import('../stores/workspace')
  return {
    calls,
    stored,
    activeTab: () => activeTabId(useWorkspaceStore.getState()),
    workspace: () => useWorkspaceStore.getState(),
  }
}

export async function closeApp() {
  await act(async () => { root?.unmount() })
  // The next render installs a new IPC mock. A pending layout save would
  // otherwise load that new store and restore the previous test's tabs.
  if (root) {
    await (await import('../stores/workspacePersist')).stopWorkspacePersistence()
    ;(await import('../lib/storeCache')).resetStoreCache()
  }
  root = undefined
  clearMocks()
  vi.unstubAllGlobals()
}

/** Let pending replies and the updates they cause finish. */
export async function settle(ms = 0) {
  for (let i = 0; i < 8; i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, ms)) })
  }
}

export function text(): string {
  return document.body.textContent ?? ''
}

/** The element with this accessible name or text. Throws with the page text when missing. */
export function find(selector: string, name: string | RegExp, within: ParentNode = document): HTMLElement {
  const matches = (value: string) => typeof name === 'string' ? value.trim() === name : name.test(value)
  const element = Array.from(within.querySelectorAll<HTMLElement>(selector))
    .find(el => matches(el.getAttribute('aria-label') ?? el.textContent ?? ''))
  if (!element) throw new Error(`No ${selector} named ${String(name)} in: ${text().slice(0, 600)}`)
  return element
}

export async function click(element: Element, init: MouseEventInit = {}) {
  await act(async () => {
    const options = { bubbles: true, cancelable: true, button: 0, ...init }
    element.dispatchEvent(new MouseEvent('mousedown', options))
    element.dispatchEvent(new MouseEvent('mouseup', options))
    element.dispatchEvent(new MouseEvent('click', options))
  })
  await settle()
}

export async function doubleClick(element: Element) {
  await act(async () => { element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
  await settle()
}

export async function focus(element: HTMLElement) {
  await act(async () => { element.focus() })
}

/** Press a key the way a browser reports it. Returns whether the app handled it. */
export async function press(init: KeyboardEventInit & { key: string }, target: Element = document.activeElement ?? document.body) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  await act(async () => { target.dispatchEvent(event) })
  await settle()
  return event.defaultPrevented
}

export async function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const prototype = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle()
}

export function rowIds(): string[] {
  return Array.from(document.querySelectorAll('[data-issue-row]')).map(el => el.getAttribute('data-issue-row')!)
}

export function row(id: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(`[data-issue-row="${id}"]`)
  if (!element) throw new Error(`No row ${id}; rows are ${rowIds().join(', ')}`)
  return element
}
