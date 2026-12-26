/**
 * Runtime IPC transport bridge between Tauri desktop IPC (`bindings.ts`) and the
 * opt-in loopback Web View companion HTTP/SSE server (`createWebTransport`).
 *
 * Inside the Tauri desktop app, Demo harness, and Vitest, every command flows
 * straight through the native `commands` object with zero overhead. When the built
 * React SPA is opened in a regular browser served by `beadspec --server` or the
 * Web View companion, commands transparently route over `/api/invoke/<wire>` using
 * the per-session bearer token stored in `sessionStorage`.
 */
import { createWebTransport, type CompanionEvent, type StreamState } from './webTransport'

export const COMPANION_TOKEN_STORAGE_KEY = 'beadspec:companion-token'

/** Parameter names for commands exposed by the Web View companion server. */
const WEB_COMMAND_ARG_NAMES: Record<string, readonly string[]> = {
  connectProject: ['projectPath'],
  detectProjectCapabilities: ['projectPath'],
  listTasks: ['projectPath', 'statusFilter', 'labelFilter', 'sortCol', 'sortDir', 'filters'],
  getTask: ['projectPath', 'issueId'],
  searchTasks: ['projectPath', 'query'],
  findSimilarIssues: ['projectPath', 'title'],
  getTaskSummaries: ['projectPath', 'ids'],
  createIssue: ['projectPath', 'issue'],
  changeIssues: ['projectPath', 'issues', 'change'],
  addComment: ['projectPath', 'issueId', 'body'],
  sendComment: ['projectPath', 'issueId', 'text'],
  getCityNeeds: ['cityPath'],
  getSessionQuestion: ['cityPath', 'sessionId'],
  answerCitySession: ['cityPath', 'sessionId', 'shown', 'allow'],
  getTaskHistory: ['projectPath', 'issueId'],
  getIssueRevision: ['projectPath'],
  getProgressOverview: ['projectPath', 'slotStarts', 'includePlans'],
  listReadyIssues: ['projectPath'],
  getNeedsYou: ['projectPath'],
  listReplies: ['projectPath'],
  getWorkspaceContext: ['projectPath'],
  listChanges: ['projectPath'],
  listChangeSummaries: ['projectPath'],
  readMainSpecs: ['projectPath'],
  checkSpecCoverage: ['projectPath', 'changeSlug'],
  buildTaskContextPack: ['projectPath', 'changeSlug', 'taskNum', 'budgetChars'],
  listEnvironments: ['savedHosts'],
  checkEnvironmentHealth: ['environmentId'],
  addObservedProject: ['projectPath'],
  removeObservedProject: ['projectPath'],
  listCliCommands: ['program'],
}

/** Commands whose generated Tauri binding returns `Promise<T>` directly rather than `Result<T, E>`. */
const UNWRAPPED_COMMANDS = new Set([
  'cancelAppUpdate',
  'cancelCliCommand',
  'cancelToolAction',
  'findEditors',
  'getGithubRepository',
  'getShortcutStatus',
  'listCliCommands',
  'listRunningWork',
  'listSshHosts',
])

/** Shown in place of what the server of the Web View has no command for. */
export const NOT_IN_WEB_VIEW = 'This is not available in the Web View. Open it in the BeadSpec+ app.'
/** How the server refuses a command it does not have (`web_companion/api.rs`). */
const NOT_SERVED = 'is not exposed over the Web View companion.'

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false
  const win = window as unknown as { __TAURI_INTERNALS__?: unknown }
  return win.__TAURI_INTERNALS__ !== undefined
}

export function isWebCompanionBrowser(): boolean {
  if (typeof window === 'undefined') return false
  if (isTauriRuntime()) return false
  if (import.meta.env.VITEST) return false
  return window.location.protocol === 'http:' || window.location.protocol === 'https:'
}

/**
 * Extracts a `#token=<hex>` fragment once into `sessionStorage` and removes it from
 * the address bar via `history.replaceState` so it never leaks into browser history.
 */
export function consumeCompanionTokenFromHash(
  loc: Pick<Location, 'hash' | 'pathname' | 'search'> = window.location,
  storage: Pick<Storage, 'getItem' | 'setItem'> = window.sessionStorage,
  hist: Pick<History, 'replaceState'> = window.history,
): string {
  const hash = loc.hash ?? ''
  if (hash.startsWith('#token=')) {
    const raw = hash.slice('#token='.length)
    const [tokenPart, ...rest] = raw.split('&')
    const token = decodeURIComponent(tokenPart).trim()
    if (token) {
      storage.setItem(COMPANION_TOKEN_STORAGE_KEY, token)
      const nextHash = rest.length > 0 ? `#${rest.join('&')}` : ''
      hist.replaceState(null, '', `${loc.pathname}${loc.search}${nextHash}`)
      return token
    }
  }
  return storage.getItem(COMPANION_TOKEN_STORAGE_KEY)?.trim() ?? ''
}

export function getWebCompanionToken(): string {
  if (typeof window === 'undefined') return ''
  try {
    return consumeCompanionTokenFromHash()
  } catch {
    return ''
  }
}

export function setWebCompanionToken(token: string): void {
  if (typeof window === 'undefined') return
  const trimmed = token.trim()
  if (trimmed) window.sessionStorage.setItem(COMPANION_TOKEN_STORAGE_KEY, trimmed)
  else window.sessionStorage.removeItem(COMPANION_TOKEN_STORAGE_KEY)
}

export function clearWebCompanionToken(): void {
  setWebCompanionToken('')
}

export function mapCommandArgs(commandName: string, positional: unknown[]): Record<string, unknown> {
  const names = WEB_COMMAND_ARG_NAMES[commandName]
  if (!names) {
    if (positional.length === 1 && positional[0] && typeof positional[0] === 'object' && !Array.isArray(positional[0])) {
      return positional[0] as Record<string, unknown>
    }
    return {}
  }
  const out: Record<string, unknown> = {}
  for (let i = 0; i < names.length && i < positional.length; i++) {
    if (positional[i] !== undefined) out[names[i]] = positional[i]
  }
  return out
}

export function subscribeWebCompanionEvents(
  onEvent: (event: CompanionEvent) => void,
  onState?: (state: StreamState) => void,
): () => void {
  const token = getWebCompanionToken()
  if (!token) return () => {}
  const transport = createWebTransport({ baseUrl: '', token })
  return transport.subscribeEvents(onEvent, onState)
}

/**
 * Wraps the generated `commands` table so standalone browser sessions served by the
 * Web View companion seamlessly invoke `/api/invoke/<wire>` while Tauri desktop,
 * demo, and unit-test sessions stay untouched.
 */
export function wrapWithWebCompanionTransport<T extends Record<string, (...args: never[]) => unknown>>(
  nativeCommands: T,
  options?: {
    isBrowser?: () => boolean
    getToken?: () => string
    fetchImpl?: typeof fetch
  },
): T {
  const checkBrowser = options?.isBrowser ?? isWebCompanionBrowser
  const readToken = options?.getToken ?? getWebCompanionToken

  return new Proxy(nativeCommands, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver)
      if (typeof prop !== 'string' || typeof value !== 'function') return value
      if (!checkBrowser()) return value

      return async (...args: unknown[]) => {
        try {
          const token = readToken()
          if (!token) throw new Error('Web View session token is not set. Paste the session token to connect.')
          const transport = createWebTransport({ baseUrl: '', token, fetchImpl: options?.fetchImpl })
          const data = await transport.invoke(prop, mapCommandArgs(prop, args))
          return UNWRAPPED_COMMANDS.has(prop) ? data : { status: 'ok', data }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          const error = message.endsWith(NOT_SERVED) ? NOT_IN_WEB_VIEW : message
          if (UNWRAPPED_COMMANDS.has(prop)) throw new Error(error)
          return { status: 'error', error }
        }
      }
    },
  })
}
