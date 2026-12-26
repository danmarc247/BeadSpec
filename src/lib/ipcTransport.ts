/** Session and transport for the browser. Specta builds command arguments and results for both clients. */
import { createWebTransport, type CompanionEvent, type StreamState } from './webTransport'

export const COMPANION_TOKEN_STORAGE_KEY = 'beadspec:companion-token'

// A desktop-only command may carry credentials or local paths. Reject it before
// building an HTTP request. The server independently checks scope and permissions.
const WEB_COMMANDS = new Set([
  'connect_project', 'list_projects', 'detect_project_capabilities', 'get_workspace_context',
  'list_tasks', 'get_task', 'get_task_history', 'get_issue_revision', 'get_task_summaries',
  'search_tasks', 'find_similar_issues', 'list_ready_issues', 'get_progress_overview',
  'get_needs_you', 'list_replies', 'create_issue', 'change_issues', 'add_comment', 'send_comment',
  'get_city_needs', 'get_session_question', 'answer_city_session',
  'list_changes', 'list_change_summaries', 'read_main_specs', 'check_spec_coverage', 'build_task_context_pack',
  'web_companion_status', 'list_observed_projects', 'add_observed_project', 'remove_observed_project',
  'get_multi_project_overview', 'list_environments', 'check_environment_health', 'list_cli_commands',
  'list_ssh_hosts', 'list_wsl_distributions', 'list_running_work', 'list_agent_runs',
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

export function subscribeWebCompanionEvents(
  onEvent: (event: CompanionEvent) => void,
  onState?: (state: StreamState) => void,
): () => void {
  const token = getWebCompanionToken()
  if (!token) return () => {}
  return webSession(token).subscribeEvents(onEvent, onState)
}

/** Reads the current session at call time. Never retain credentials in a query key. */
export function webSession(token = getWebCompanionToken()) {
  if (!token) throw new Error('Web View session token is not set. Paste the session token to connect.')
  return createWebTransport({ baseUrl: '', token })
}

/** Reject with the same string error as Tauri so Specta can apply the command's result type. */
export async function invokeWeb<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!WEB_COMMANDS.has(command)) return Promise.reject(NOT_IN_WEB_VIEW)
  try {
    return await webSession().invoke<T>(command, args)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return Promise.reject(message.endsWith(NOT_SERVED) ? NOT_IN_WEB_VIEW : message)
  }
}
