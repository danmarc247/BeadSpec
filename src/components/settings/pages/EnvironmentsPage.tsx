import { useCallback, useEffect, useMemo, useState } from 'react'
import type { EnvironmentEntry, EnvironmentHealth } from '../../../bindings'
import { checkEnvironmentHealth, listEnvironments } from '../../../ipc'
import {
  environmentKindLabel,
  formatHealthSummary,
  groupEnvironments,
  loadSavedSshHosts,
  saveSshHosts,
} from '../../../lib/environments'
import { Button } from '../../ui/Button'
import { TextInput } from '../../ui/Field'
import { Icon } from '../../ui/Icon'
import { SettingRow, SettingsGroup } from '../parts'
import { WebCompanionSection } from './WebCompanionSection'

export function EnvironmentsPage() {
  const [savedHosts, setSavedHosts] = useState<string[]>(() => loadSavedSshHosts())
  const [hostInput, setHostInput] = useState('')
  const [entries, setEntries] = useState<EnvironmentEntry[]>([])
  const [healthById, setHealthById] = useState<Record<string, EnvironmentHealth>>({})
  const [checkingId, setCheckingId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async (hosts: string[]) => {
    setLoading(true)
    setError(null)
    try {
      const list = await listEnvironments(hosts)
      setEntries(list)
    } catch (err) {
      setError(typeof err === 'string' ? err : err instanceof Error ? err.message : 'Could not list environments.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh(savedHosts)
  }, [refresh, savedHosts])

  const checkHealth = useCallback(async (id: string) => {
    setCheckingId(id)
    try {
      const result = await checkEnvironmentHealth(id)
      setHealthById(prev => ({ ...prev, [id]: result }))
    } catch (err) {
      setHealthById(prev => ({
        ...prev,
        [id]: {
          id,
          status: 'unreachable',
          os: null,
          arch: null,
          login_path: null,
          detail: typeof err === 'string' ? err : err instanceof Error ? err.message : 'Health check failed.',
          checked_at: new Date().toISOString(),
        },
      }))
    } finally {
      setCheckingId(prev => (prev === id ? null : prev))
    }
  }, [])

  const addHost = useCallback(() => {
    const trimmed = hostInput.trim()
    if (!trimmed) return
    const next = saveSshHosts([...savedHosts, trimmed])
    setSavedHosts(next)
    setHostInput('')
  }, [hostInput, savedHosts])

  const removeHost = useCallback((host: string) => {
    const next = saveSshHosts(savedHosts.filter(item => item !== host))
    setSavedHosts(next)
  }, [savedHosts])

  const grouped = useMemo(() => groupEnvironments(entries), [entries])

  return (
    <>
      <SettingsGroup
        title="Environments"
        note="Hosts from ~/.ssh/config and saved SSH hosts appear here alongside this computer, WSL distributions, and the sample project."
      >
        <SettingRow
          label="Saved SSH hosts"
          description="Add a host alias or user@host[:port] to include alongside ~/.ssh/config."
          htmlFor="settings-saved-ssh-host"
        >
          <form
            className="flex w-full max-w-xs items-center gap-2"
            onSubmit={event => {
              event.preventDefault()
              addHost()
            }}
          >
            <TextInput
              id="settings-saved-ssh-host"
              placeholder="dev@build-box"
              value={hostInput}
              onChange={event => setHostInput(event.target.value)}
            />
            <Button type="submit" size="sm" variant="secondary" disabled={!hostInput.trim()}>
              Add
            </Button>
          </form>
        </SettingRow>

        {error && (
          <div role="alert" className="py-3 text-xs text-(--color-danger)">
            {error}
          </div>
        )}

        <div className="flex flex-col gap-3 py-3" aria-busy={loading}>
          <EnvironmentListSection
            title="Local and WSL"
            entries={grouped.local}
            healthById={healthById}
            checkingId={checkingId}
            onCheck={checkHealth}
          />
          <EnvironmentListSection
            title="Remote SSH"
            entries={grouped.remote}
            healthById={healthById}
            checkingId={checkingId}
            onCheck={checkHealth}
            onRemoveSaved={removeHost}
          />
          <EnvironmentListSection
            title="Demo"
            entries={grouped.demo}
            healthById={healthById}
            checkingId={checkingId}
            onCheck={checkHealth}
          />
        </div>
      </SettingsGroup>

      <WebCompanionSection />
    </>
  )
}

function EnvironmentListSection({
  title,
  entries,
  healthById,
  checkingId,
  onCheck,
  onRemoveSaved,
}: {
  title: string
  entries: EnvironmentEntry[]
  healthById: Record<string, EnvironmentHealth>
  checkingId: string | null
  onCheck: (id: string) => void
  onRemoveSaved?: (label: string) => void
}) {
  if (entries.length === 0) return null
  return (
    <div>
      <div className="mb-1.5 text-xs font-medium text-(--color-fg-subtle)">{title}</div>
      <ul className="divide-y divide-(--color-border) rounded-md border border-(--color-border) bg-(--color-bg)">
        {entries.map(entry => {
          const health = healthById[entry.id]
          const isChecking = checkingId === entry.id
          return (
            <li
              key={entry.id}
              data-environment-id={entry.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium text-(--color-fg)">{entry.label}</span>
                  <span className="rounded bg-(--color-surface) px-1.5 py-0.5 text-2xs text-(--color-fg-muted)">
                    {environmentKindLabel(entry.kind)}
                  </span>
                  {entry.source === 'ssh_config' && (
                    <span className="text-2xs text-(--color-fg-subtle)">~/.ssh/config</span>
                  )}
                </div>
                <div className="mt-0.5 truncate text-(--color-fg-subtle)">
                  {formatHealthSummary(health)}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={isChecking}
                  onClick={() => onCheck(entry.id)}
                >
                  <Icon name={isChecking ? 'Loader2' : 'HeartPulse'} size="sm" className={isChecking ? 'animate-spin' : undefined} />
                  {isChecking ? 'Checking' : 'Check health'}
                </Button>
                {entry.source === 'saved' && onRemoveSaved && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${entry.label}`}
                    onClick={() => onRemoveSaved(entry.label)}
                  >
                    <Icon name="Trash2" size="sm" />
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
