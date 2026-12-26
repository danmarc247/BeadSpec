import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  clearWebCompanionToken,
  getWebCompanionToken,
  isWebCompanionBrowser,
  setWebCompanionToken,
  subscribeWebCompanionEvents,
} from '../lib/ipcTransport'
import { createWebTransport, type StreamState } from '../lib/webTransport'
import { useCheckWebEditor } from '../hooks/useWebEditor'
import { Button } from './ui/Button'
import { Icon } from './ui/Icon'

const LABELS: Record<Exclude<StreamState, 'refused'> | 'connecting', string> = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'No connection. Trying again…',
}

/**
 * Mounted lazily ONLY when the React SPA is opened in a standalone web browser
 * served by `beadspec --server` or the Web View companion server.
 * Handles session bearer token entry (stored in `sessionStorage`) and live SSE
 * cache invalidation on `projects-updated`.
 */
export function WebCompanionBridge() {
  const queryClient = useQueryClient()
  const [token, setToken] = useState(() => getWebCompanionToken())
  const [session, setSession] = useState(0)
  useCheckWebEditor(token, session)
  const [input, setInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [state, setState] = useState<keyof typeof LABELS>('connecting')
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    if (!token || !isWebCompanionBrowser()) return
    setState('connecting')
    return subscribeWebCompanionEvents(
      evt => {
        // `ready` also comes after each new connection, when changes can have been missed.
        if (evt.event === 'projects-updated' || evt.event === 'ready') {
          void queryClient.invalidateQueries()
        }
      },
      next => {
        if (next !== 'refused') return setState(next)
        clearWebCompanionToken()
        setToken('')
        setError('This session has ended. Paste the token of the new session.')
      },
    )
  }, [token, queryClient])

  if (!isWebCompanionBrowser()) return null

  const connect = async () => {
    const candidate = input.trim()
    if (!candidate) return
    setChecking(true)
    setError(null)
    try {
      await createWebTransport({ baseUrl: '', token: candidate }).health()
      setWebCompanionToken(candidate)
      setSession(previous => previous + 1)
      setToken(candidate)
      setInput('')
      await queryClient.invalidateQueries()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid session token')
    } finally {
      setChecking(false)
    }
  }

  if (token) {
    return (
      <div
        data-testid="web-companion-bar"
        className="flex shrink-0 items-center justify-between gap-3 border-b border-(--color-border) bg-(--color-surface) px-4 py-1.5 text-xs text-(--color-fg-muted)"
      >
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={state === 'live' ? 'size-2 rounded-full bg-(--color-success)' : 'size-2 rounded-full bg-(--color-fg-subtle)'}
          />
          <span role="status">Web View companion ({LABELS[state]})</span>
        </span>
        <div className="flex items-center gap-2">
          <Button size="xs" variant="ghost" onClick={() => window.location.assign('/observer')}>All projects</Button>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => void queryClient.invalidateQueries()}
          >
            Refresh
          </Button>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              clearWebCompanionToken()
              setToken('')
            }}
          >
            Disconnect
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div
      data-testid="web-companion-auth"
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--color-bg) p-6 text-(--color-fg)"
    >
      <div className="w-full max-w-md space-y-4 rounded-xl border border-(--color-border) bg-(--color-surface) p-6">
        <div className="flex items-center gap-2">
          <Icon name="Globe" size="md" className="text-(--color-accent-text)" />
          <h1 className="text-base font-semibold">Connect to BeadSpec+ Web View</h1>
        </div>
        <p className="text-xs leading-relaxed text-(--color-fg-muted)">
          Paste the reader or editor token from your server, or the reader token from Settings. The token stays in{' '}
          <code className="font-mono">sessionStorage</code> for this browser tab only.
        </p>
        <div className="flex items-center gap-2">
          <input
            type="password"
            aria-label="Session bearer token"
            placeholder="64-character session token"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') void connect()
            }}
            className="h-(--control-h) min-w-0 flex-1 rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 text-sm text-(--color-fg)"
          />
          <Button variant="primary" loading={checking} disabled={!input.trim()} onClick={() => void connect()}>
            Connect
          </Button>
        </div>
        {error && <p role="alert" className="text-xs text-(--color-danger)">{error}</p>}
      </div>
    </div>
  )
}
