import { useCallback, useEffect, useState } from 'react'
import type { WebCompanionStatus } from '../../../bindings'
import { startWebCompanion, stopWebCompanion, webCompanionStatus } from '../../../ipc'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { SettingsGroup, SwitchRow } from '../parts'

const STOPPED: WebCompanionStatus = {
  running: false,
  bind_addr: null,
  port: null,
  url: null,
  token: null,
  tailscale_command: null,
  ssh_tunnel_command: null,
}

export function WebCompanionSection() {
  const [status, setStatus] = useState<WebCompanionStatus>(STOPPED)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [showToken, setShowToken] = useState(false)

  useEffect(() => {
    let active = true
    webCompanionStatus()
      .then(next => { if (active) setStatus(next) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const toggle = useCallback(async (nextEnabled: boolean) => {
    setBusy(true)
    setError(null)
    try {
      const next = nextEnabled
        ? await startWebCompanion(null, '127.0.0.1')
        : await stopWebCompanion()
      setStatus(next)
      if (!next.running) setShowToken(false)
    } catch (err) {
      setError(typeof err === 'string' ? err : err instanceof Error ? err.message : 'Could not change companion server state.')
    } finally {
      setBusy(false)
    }
  }, [])

  const copyText = useCallback(async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(label)
      setTimeout(() => setCopied(prev => (prev === label ? null : prev)), 2000)
    } catch {
      setCopied(null)
    }
  }, [])

  return (
    <SettingsGroup
      title="Web View companion"
      note="Off by default. Binds to 127.0.0.1 only, rejects cross-origin requests, and requires the per-session bearer token in the Authorization header. The token is never placed in a URL query string."
    >
      <SwitchRow
        label="Web View companion server"
        description={
          status.running && status.bind_addr
            ? `Running on ${status.bind_addr}. Stopped automatically when BeadSpec+ exits.`
            : 'Stopped. Start it to serve BeadSpec+ locally for Tailscale Serve or an SSH local port forward.'
        }
        locked={busy}
        checked={status.running}
        onChange={checked => { void toggle(checked) }}
      />

      {error && (
        <div role="alert" className="py-3 text-xs text-(--color-danger)">
          {error}
        </div>
      )}

      {status.running && status.bind_addr && (
        <div className="flex flex-col gap-3 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-(--color-fg-subtle)">Loopback address</div>
              <code className="mt-0.5 block truncate font-mono text-(--color-fg)">{status.url ?? `http://${status.bind_addr}`}</code>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => { if (status.url) void copyText('url', status.url) }}
            >
              <Icon name={copied === 'url' ? 'Check' : 'Copy'} size="sm" />
              {copied === 'url' ? 'Copied' : 'Copy address'}
            </Button>
          </div>

          {status.token && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--color-border) pt-3">
              <div className="min-w-0 flex-1">
                <div className="text-(--color-fg-subtle)">Session bearer token</div>
                <code className="mt-0.5 block truncate font-mono text-(--color-fg)">
                  {showToken ? status.token : '••••••••••••••••••••••••••••••••'}
                </code>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => setShowToken(prev => !prev)}>
                  <Icon name={showToken ? 'EyeOff' : 'Eye'} size="sm" />
                  {showToken ? 'Hide' : 'Show'}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => void copyText('token', status.token!)}>
                  <Icon name={copied === 'token' ? 'Check' : 'Copy'} size="sm" />
                  {copied === 'token' ? 'Copied' : 'Copy token'}
                </Button>
              </div>
            </div>
          )}

          {status.tailscale_command && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--color-border) pt-3">
              <div className="min-w-0 flex-1">
                <div className="text-(--color-fg-subtle)">Tailscale Serve</div>
                <code className="mt-0.5 block truncate font-mono text-(--color-fg)">{status.tailscale_command}</code>
              </div>
              <Button size="sm" variant="secondary" onClick={() => void copyText('tailscale', status.tailscale_command!)}>
                <Icon name={copied === 'tailscale' ? 'Check' : 'Copy'} size="sm" />
                {copied === 'tailscale' ? 'Copied' : 'Copy Tailscale command'}
              </Button>
            </div>
          )}

          {status.ssh_tunnel_command && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--color-border) pt-3">
              <div className="min-w-0 flex-1">
                <div className="text-(--color-fg-subtle)">SSH local forward</div>
                <code className="mt-0.5 block truncate font-mono text-(--color-fg)">{status.ssh_tunnel_command}</code>
              </div>
              <Button size="sm" variant="secondary" onClick={() => void copyText('ssh', status.ssh_tunnel_command!)}>
                <Icon name={copied === 'ssh' ? 'Check' : 'Copy'} size="sm" />
                {copied === 'ssh' ? 'Copied' : 'Copy SSH command'}
              </Button>
            </div>
          )}
        </div>
      )}
    </SettingsGroup>
  )
}
