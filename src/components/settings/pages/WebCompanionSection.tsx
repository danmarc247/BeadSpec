import { useCallback, useEffect, useState } from 'react'
import type { MultiProjectOverview, WebCompanionStatus } from '../../../bindings'
import {
  addObservedProject,
  getMultiProjectOverview,
  removeObservedProject,
  startWebCompanion,
  stopWebCompanion,
  webCompanionStatus,
} from '../../../ipc'
import { useActiveProject } from '../../../hooks/useProject'
import { formatRelativeWhen } from '../../../lib/usability/helpers'
import { useCopyFeedback } from '../../../lib/usability/useCopyFeedback'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { SettingsGroup, SwitchRow } from '../parts'

const STOPPED: WebCompanionStatus = {
  running: false,
  bind_addr: null,
  port: null,
  url: null,
  url_with_fragment: null,
  token: null,
  tailscale_command: null,
  ssh_tunnel_command: null,
  ssh_config_snippet: null,
  cli_command: 'beadspec --server',
  observed_projects: [],
}

export function WebCompanionSection() {
  const activeProjectPath = useActiveProject()
  const [status, setStatus] = useState<WebCompanionStatus>(STOPPED)
  const [overview, setOverview] = useState<MultiProjectOverview | null>(null)
  const [newPath, setNewPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { copiedKey: copied, copy: copyText } = useCopyFeedback()
  const [showToken, setShowToken] = useState(false)

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      const [nextStatus, nextOverview] = await Promise.all([
        webCompanionStatus(),
        getMultiProjectOverview().catch(() => null),
      ])
      setStatus(nextStatus)
      if (nextOverview) setOverview(nextOverview)
    } catch {
      // keep existing status on transient error
    } finally {
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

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

  const handleAddProject = useCallback(async (pathToAdd: string) => {
    const trimmed = pathToAdd.trim()
    if (!trimmed) return
    setBusy(true)
    setError(null)
    try {
      await addObservedProject(trimmed)
      setNewPath('')
      await refresh()
    } catch (err) {
      setError(typeof err === 'string' ? err : err instanceof Error ? err.message : 'Could not observe project.')
    } finally {
      setBusy(false)
    }
  }, [refresh])

  const handleRemoveProject = useCallback(async (pathToRemove: string) => {
    setBusy(true)
    setError(null)
    try {
      await removeObservedProject(pathToRemove)
      await refresh()
    } catch (err) {
      setError(typeof err === 'string' ? err : err instanceof Error ? err.message : 'Could not remove project.')
    } finally {
      setBusy(false)
    }
  }, [refresh])

  const canAddActiveProject = Boolean(
    activeProjectPath && !status.observed_projects.includes(activeProjectPath),
  )

  return (
    <SettingsGroup
      title="Web View companion & headless server"
      note="Off by default. Binds to 127.0.0.1 only, uses HTTP/1.1 keep-alive with ETag caching, rejects cross-origin requests, and requires the per-session bearer token in the Authorization header."
    >
      <SwitchRow
        label="Web View companion server"
        description={
          status.running && status.bind_addr
            ? `Running on ${status.bind_addr}. Stopped automatically when BeadSpec+ exits.`
            : 'Stopped. Start it to observe one or more projects locally, via Tailscale Serve, or via an SSH local port forward.'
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
              <div className="text-(--color-fg-subtle)">Loopback address (Multi-Project Observer at /observer)</div>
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
              <div className="flex shrink-0 items-center gap-2">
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

          {status.ssh_config_snippet && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--color-border) pt-3">
              <div className="min-w-0 flex-1">
                <div className="text-(--color-fg-subtle)">Persistent ~/.ssh/config forward</div>
                <code className="mt-0.5 block truncate font-mono text-(--color-fg)">{status.ssh_config_snippet}</code>
              </div>
              <Button size="sm" variant="secondary" onClick={() => void copyText('ssh-cfg', status.ssh_config_snippet!)}>
                <Icon name={copied === 'ssh-cfg' ? 'Check' : 'Copy'} size="sm" />
                {copied === 'ssh-cfg' ? 'Copied' : 'Copy LocalForward'}
              </Button>
            </div>
          )}

          {status.url_with_fragment && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--color-border) pt-3">
              <div className="min-w-0 flex-1">
                <div className="text-(--color-fg-subtle)">One-click Observer URL (fragment token stays client-side)</div>
                <code className="mt-0.5 block truncate font-mono text-(--color-fg)">
                  {showToken ? status.url_with_fragment : `${status.url}/observer#token=••••••••`}
                </code>
              </div>
              <Button size="sm" variant="secondary" onClick={() => void copyText('frag-url', status.url_with_fragment!)}>
                <Icon name={copied === 'frag-url' ? 'Check' : 'Copy'} size="sm" />
                {copied === 'frag-url' ? 'Copied' : 'Copy one-click URL'}
              </Button>
            </div>
          )}
        </div>
      )}

      {status.cli_command && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--color-border) py-3 text-xs">
          <div className="min-w-0 flex-1">
            <div className="text-(--color-fg-subtle)">Headless CLI server (run without GUI)</div>
            <code className="mt-0.5 block truncate font-mono text-(--color-fg)">{status.cli_command}</code>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void copyText('cli', status.cli_command!)}>
            <Icon name={copied === 'cli' ? 'Check' : 'Copy'} size="sm" />
            {copied === 'cli' ? 'Copied' : 'Copy CLI command'}
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-3 border-t border-(--color-border) py-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-medium text-(--color-fg)">
              Observed projects ({status.observed_projects.length})
              {overview?.generated_at && (
                <span
                  title={overview.generated_at}
                  className="ml-2 font-normal text-(--color-fg-subtle)"
                >
                  · Updated {formatRelativeWhen(overview.generated_at) || 'just now'}
                </span>
              )}
            </div>
            <div className="text-(--color-fg-subtle)">
              Observe multiple repositories simultaneously in the Web View companion and headless CLI server.
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canAddActiveProject && activeProjectPath && (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void handleAddProject(activeProjectPath)}>
                <Icon name="Plus" size="sm" />
                Add current project
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={refreshing} onClick={() => void refresh()}>
              <Icon name="RefreshCw" size="sm" />
              Refresh
            </Button>
          </div>
        </div>

        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={e => {
            e.preventDefault()
            void handleAddProject(newPath)
          }}
        >
          <input
            type="text"
            value={newPath}
            onChange={e => setNewPath(e.target.value)}
            placeholder="/path/to/another/project"
            aria-label="Project path to observe"
            className="h-(--control-h) min-w-0 flex-1 rounded-md border border-(--color-border-control) bg-(--color-bg) px-(--space-control-x) font-mono text-xs text-(--color-fg) placeholder:text-(--color-fg-subtle) focus:border-(--color-accent-text) focus:outline-none"
          />
          <Button size="sm" variant="secondary" type="submit" disabled={busy || !newPath.trim()}>
            <Icon name="Plus" size="sm" />
            Observe
          </Button>
        </form>

        {overview && overview.projects.length > 0 && (
          <div className="@container">
            <div className="grid gap-2 @compact:grid-cols-2">
              {overview.projects.map(project => (
                <div
                  key={project.project_path}
                  className="flex flex-col gap-2 rounded-md border border-(--color-border) bg-(--color-surface) p-3 shadow-(--shadow-panel)"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-(--color-fg)">{project.name}</div>
                      <div className="truncate font-mono text-2xs text-(--color-fg-subtle)">{project.project_path}</div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`Remove ${project.name}`}
                      onClick={() => void handleRemoveProject(project.project_path)}
                    >
                      <Icon name="X" size="sm" />
                    </Button>
                  </div>
                  {project.error ? (
                    <div className="text-2xs text-(--color-danger)">{project.error}</div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 text-2xs tabular-nums text-(--color-fg-muted)">
                      <span>Open: {project.open_count}</span>
                      <span>Active: {project.in_progress_count}</span>
                      <span>Blocked: {project.blocked_count}</span>
                      <span>Closed: {project.closed_count}</span>
                      {project.has_openspec && <span className="text-(--color-accent-text)">OpenSpec</span>}
                      {project.has_gas_city && <span className="text-(--color-accent-text)">Gas City</span>}
                      {project.has_gitnexus && <span className="text-(--color-accent-text)">GitNexus</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </SettingsGroup>
  )
}
