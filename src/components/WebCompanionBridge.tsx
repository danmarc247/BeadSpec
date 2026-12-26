import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  webSession,
  clearWebCompanionToken,
  getWebCompanionToken,
  isWebCompanionBrowser,
  setWebCompanionToken,
  subscribeWebCompanionEvents,
} from '../lib/ipcTransport'
import type { StreamState } from '../lib/webTransport'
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
export function WebCompanionBridge({ children }: { children?: (bar: ReactNode) => ReactNode }) {
  const queryClient = useQueryClient()
  const [token, setToken] = useState(() => getWebCompanionToken())
  const [session, setSession] = useState(0)
  const [verified, setVerified] = useState(false)
  useCheckWebEditor(verified ? token : '', session)
  const pending = useRef(false)
  const [input, setInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [state, setState] = useState<keyof typeof LABELS>('connecting')
  const [checking, setChecking] = useState(false)
  const disconnect = useCallback(() => {
    clearWebCompanionToken()
    setToken('')
    setVerified(false)
    setState('connecting')
    queryClient.clear()
  }, [queryClient])

  // iOS resizes and pans the visual viewport when the keyboard opens.
  // Keep the shared dialog footer inside it without changing pinch zoom.
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport || !isWebCompanionBrowser()) return
    const style = document.documentElement.style
    const reset = () => {
      style.removeProperty('--dialog-center')
      style.removeProperty('--dialog-height')
    }
    const fit = () => {
      if (viewport.scale !== 1 || viewport.height >= window.innerHeight) return reset()
      style.setProperty('--dialog-center', `${viewport.offsetTop + viewport.height / 2}px`)
      style.setProperty('--dialog-height', `${Math.max(0, viewport.height - 16)}px`)
    }
    fit()
    viewport.addEventListener('resize', fit)
    viewport.addEventListener('scroll', fit)
    return () => {
      viewport.removeEventListener('resize', fit)
      viewport.removeEventListener('scroll', fit)
      reset()
    }
  }, [])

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
        if (next === 'live') setVerified(true)
        if (next !== 'refused') return setState(next)
        disconnect()
        setError('This session has ended. Paste the token of the new session.')
      },
    )
  }, [token, queryClient, disconnect])

  if (!isWebCompanionBrowser()) return null

  const connect = async () => {
    const candidate = input.trim()
    if (!candidate || pending.current) return
    if (/^https?:\/\//i.test(candidate) || candidate.startsWith('#token=')) {
      setError('That looks like a private link. Open the full link in your address bar or paste only the token here.')
      return
    }
    pending.current = true
    setChecking(true)
    setError(null)
    try {
      await webSession(candidate).health()
      setWebCompanionToken(candidate)
      setSession(previous => previous + 1)
      setVerified(true)
      setToken(candidate)
      setInput('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid session token')
    } finally {
      pending.current = false
      setChecking(false)
    }
  }

  if (token) {
    const bar = (
      <div
        data-testid="web-companion-bar"
        className="@container flex shrink-0 items-center justify-between gap-1 border-b border-(--color-border) bg-(--color-surface) px-2 py-1 text-xs text-(--color-fg-muted)"
      >
        <span className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={state === 'live' ? 'size-2 rounded-full bg-(--color-success)' : 'size-2 rounded-full bg-(--color-fg-subtle)'}
          />
          <span role="status">
            <span className="hidden @lg:inline">Web View · </span>
            <span className="@max-lg:sr-only">{LABELS[state]}</span>
            <span aria-hidden="true" className="@lg:hidden">{state === 'live' ? 'Live' : state === 'connecting' ? 'Joining' : 'Offline'}</span>
          </span>
        </span>
        <div className="flex items-center @lg:gap-2 @max-lg:[&>button]:min-h-11 @max-lg:[&>button]:px-1.5">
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
            onClick={disconnect}
          >
            Disconnect
          </Button>
        </div>
      </div>
    )
    // A private link or a restored tab is only trusted after the server accepts
    // the event stream. A transient reconnect keeps the current workspace open.
    if (!verified && children) {
      return (
        <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-(--color-bg) text-(--color-fg)">
          <p role="status">{LABELS[state]}</p>
          <Button onClick={disconnect}>Use another token</Button>
        </div>
      )
    }
    return children ? children(bar) : bar
  }

  return (
    <div
      data-testid="web-companion-auth"
      className="@container fixed inset-0 z-50 flex overflow-y-auto bg-(--color-bg) p-4 text-(--color-fg)"
    >
      <div className="m-auto w-full min-w-0 max-w-lg space-y-4 rounded-xl border border-(--color-border) bg-(--color-surface) p-4 @sm:p-6">
        <div className="flex items-center gap-2">
          <Icon name="Globe" size="md" className="text-(--color-accent-text)" />
          <h1 className="text-base font-semibold">Connect to BeadSpec+ Web View</h1>
        </div>
        <p className="text-xs leading-relaxed text-(--color-fg-muted)">
          Paste your reader or editor token. It stays in this tab. If you have a private link, open it in your browser’s address bar to sign in.
        </p>
        <div className="flex flex-col gap-2 @sm:flex-row @sm:items-center">
          <input
            type="password"
            aria-label="Session bearer token"
            placeholder="64-character session token"
            value={input}
            onChange={e => { setInput(e.target.value); setError(null) }}
            onKeyDown={e => {
              if (e.key === 'Enter') void connect()
            }}
            className="h-(--control-h) min-w-0 @max-sm:min-h-11 @sm:flex-1 rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 text-sm text-(--color-fg)"
          />
          <Button className="@max-sm:min-h-11" variant="primary" loading={checking} disabled={!input.trim()} onClick={() => void connect()}>
            Connect
          </Button>
        </div>
        {error && <p role="alert" className="text-xs text-(--color-danger)">{error}</p>}
        <div className="space-y-2 border-t border-(--color-border) pt-4 text-xs leading-relaxed text-(--color-fg-muted)">
          <h2 className="font-semibold text-(--color-fg)">Where do I get a token?</h2>
          <p><strong>WSL or Linux service</strong> · Run this in the terminal where you installed BeadSpec+. Paste the output above for read-only access.</p>
          <code className="block rounded-md bg-(--color-bg) p-2 font-mono break-all select-all">cat ~/.config/beadspec-server/token</code>
          <p><strong>Desktop app</strong> · Copy the token from Settings → Environments &amp; Web View.</p>
          <details>
            <summary className="cursor-pointer text-(--color-accent-text)">Need to edit issues?</summary>
            <p className="my-2">If the service has editing enabled, run this on the host and open the private link it prints.</p>
            <code className="block rounded-md bg-(--color-bg) p-2 font-mono break-all select-all">~/.local/share/beadspec-server/current/headless.sh editor-link</code>
          </details>
          <p>Keep tokens and private links out of chats and screenshots.</p>
        </div>
      </div>
    </div>
  )
}
