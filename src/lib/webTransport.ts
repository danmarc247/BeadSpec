/**
 * Compact HTTP/SSE transport shim for the opt-in loopback Web View companion server.
 * Mirrors `src/demo/ipc.ts` dispatch, sending the per-session bearer token exclusively
 * in the `Authorization` header (never in URL query parameters).
 */

import type { MultiProjectOverview } from '../bindings'

export interface WebTransportConfig {
  /** Base origin of the companion server, e.g. `http://127.0.0.1:43173` or `""` for same-origin. */
  baseUrl: string
  /** Per-session bearer token copied from Settings. */
  token: string
  /** Optional custom fetch implementation for tests. */
  fetchImpl?: typeof fetch
}

export interface CompanionEvent {
  event: string
  data: string
}

/** `refused`: the server does not know the token, so another try is of no use. */
export type StreamState = 'live' | 'reconnecting' | 'refused'

/** Pauses between the tries to connect again. The last one repeats. */
export const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000]

export interface CompanionHealth {
  status: string
  service: string
  observed_projects: number
}

export const toWireCommand = (name: string): string =>
  name.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)

function authHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    ...extra,
  }
}

export function createWebTransport(config: WebTransportConfig) {
  const base = config.baseUrl.replace(/\/+$/, '')
  const send = config.fetchImpl ?? globalThis.fetch
  // A 307/308 can replay the request body at another origin even if the bearer header is removed.
  const runFetch = (url: string, init: RequestInit) => send(url, { ...init, credentials: 'omit', redirect: 'error' })

  async function health(): Promise<CompanionHealth> {
    const res = await runFetch(`${base}/api/health`, {
      method: 'GET',
      headers: authHeaders(config.token),
    })
    if (res.status === 401) throw new Error('This token was rejected. Copy a current token from the server and try again.')
    if (!res.ok) {
      throw new Error(`Companion health check failed (${res.status})`)
    }
    return res.json() as Promise<CompanionHealth>
  }

  async function invoke<T = unknown>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    const wire = toWireCommand(command)
    const res = await runFetch(`${base}/api/invoke/${encodeURIComponent(wire)}`, {
      method: 'POST',
      headers: authHeaders(config.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(args),
    })
    if (res.status === 401) throw new Error('Companion server rejected the session token.')
    if (res.status === 403) throw new Error('Companion server rejected a cross-origin request.')
    const payload = (await res.json()) as { status: 'ok'; data: T } | { status: 'error'; error: unknown }
    if (payload.status === 'error') {
      throw payload.error
    }
    return payload.data
  }

  function listObservedProjects(): Promise<string[]> {
    return invoke<string[]>('listObservedProjects')
  }

  function addObservedProject(projectPath: string): Promise<string[]> {
    return invoke<string[]>('addObservedProject', { projectPath })
  }

  function removeObservedProject(projectPath: string): Promise<string[]> {
    return invoke<string[]>('removeObservedProject', { projectPath })
  }

  function getMultiProjectOverview(): Promise<MultiProjectOverview> {
    return invoke<MultiProjectOverview>('getMultiProjectOverview')
  }

  /**
   * Streams Server-Sent Events from `/api/events` using `fetch` so the bearer token
   * stays in the `Authorization` header and never appears in the URL. A stream that ended or
   * failed is opened again until the returned function is called. The server starts each stream
   * with the event `ready`.
   */
  function subscribeEvents(
    onEvent: (event: CompanionEvent) => void,
    onState?: (state: StreamState) => void,
  ): () => void {
    const controller = new AbortController()
    let retry: ReturnType<typeof setTimeout> | undefined
    let failures = 0
    const open = async () => {
      try {
        const res = await runFetch(`${base}/api/events`, {
          method: 'GET',
          headers: authHeaders(config.token, { Accept: 'text/event-stream' }),
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        if (res.status === 401) {
          onState?.('refused')
          return
        }
        if (!res.ok || !res.body) {
          throw new Error(`Companion event stream failed (${res.status})`)
        }
        failures = 0
        onState?.('live')
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        while (true) {
          const { done, value } = await reader.read()
          if (controller.signal.aborted) return
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const blocks = buffer.split('\n\n')
          buffer = blocks.pop() ?? ''
          for (const block of blocks) {
            const parsed = parseSseBlock(block)
            if (parsed) onEvent(parsed)
          }
        }
      } catch {
        // Handled like a stream that ended.
      }
      if (controller.signal.aborted) return
      onState?.('reconnecting')
      retry = setTimeout(() => void open(), RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)])
    }
    void open()
    return () => {
      controller.abort()
      clearTimeout(retry)
    }
  }

  return {
    health,
    invoke,
    listObservedProjects,
    addObservedProject,
    removeObservedProject,
    getMultiProjectOverview,
    subscribeEvents,
  }
}

export function parseSseBlock(block: string): CompanionEvent | null {
  let event = 'message'
  const dataLines: string[] = []
  for (const rawLine of block.split('\n')) {
    const line = rawLine.replace(/\r$/, '')
    if (!line || line.startsWith(':')) continue
    if (line.startsWith('event:')) {
      event = line.slice(6).trim()
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart())
    }
  }
  if (dataLines.length === 0) return null
  return { event, data: dataLines.join('\n') }
}
