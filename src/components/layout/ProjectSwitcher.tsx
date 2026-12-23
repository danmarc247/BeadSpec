import { useState, useEffect, useRef } from 'react'
import { load } from '@tauri-apps/plugin-store'
import { commands, unwrap } from '../../ipc'
import type { ProjectMeta } from '../../bindings'
import { useProjectStore, connectProjectWithContext } from '../../hooks/useProject'
import { hasUnsavedDescriptions } from '../../stores/descriptionDrafts'
import { useAppState } from '../../contexts/HashStateContext'
import { useWorkspaceStore } from '../../stores/workspace'
import { writeGroupBy } from '../../stores/layoutStore'
import {
  isSshProject,
  isWslProject,
  mergeProjects,
  projectBaseName,
  projectOriginTag,
} from '../../lib/projectPath'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

function parseConnectError(e: unknown): string {
  const raw = typeof e === 'string' ? e : null
  if (raw) {
    if (raw.startsWith('port_not_configured')) {
      return 'No Dolt port configured — start the server with `bd dolt-start`'
    }
    if (raw.startsWith('server_not_running:')) {
      const port = raw.slice('server_not_running:'.length)
      return `Dolt server not running on port ${port} — run \`bd dolt-start\``
    }
    if (raw.startsWith('connection_failed:')) {
      const reason = raw.slice('connection_failed:'.length)
      return `Cannot connect to Dolt: ${reason}`
    }
    return raw
  }
  return 'Failed to connect to project'
}

export function ProjectSwitcher() {
  const { activeProject, activeProjectId, setActiveProject } = useProjectStore()
  const { setState: setHashState } = useAppState()
  const [open, setOpen] = useState(false)
  const [projects, setProjects] = useState<ProjectMeta[]>([])
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [addingPath, setAddingPath] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [discoveredRigs, setDiscoveredRigs] = useState<ProjectMeta[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  const activeName = projects.find(p => p.project_path === activeProject)?.name
    ?? (activeProject ? projectBaseName(activeProject) : 'No project')

  // Load discovered and saved projects on mount
  useEffect(() => {
    Promise.all([
      unwrap(commands.listProjects()),
      load('app.json')
        .then(async store => {
          const saved = await store.get<ProjectMeta[]>('saved-projects') ?? []
          const legacySsh = await store.get<ProjectMeta[]>('ssh-projects') ?? []
          return mergeProjects(saved, legacySsh)
        })
        .catch(() => [] as ProjectMeta[]),
    ]).then(([discovered, saved]) => setProjects(mergeProjects(discovered, saved))).catch(console.error)
  }, [])

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const switchProject = async (path: string, adding = false) => {
    if (hasUnsavedDescriptions(activeProject)) {
      const ok = window.confirm('A description in this project has unsaved changes. They are kept as a draft on that issue. Switch project anyway?')
      if (!ok) return
    }
    setConnectError(null)
    setConnecting(true)
    if (!adding) setOpen(false)

    // Clear active project and workspace context BEFORE awaiting connect so React Query
    // hooks stop firing queries against the old pool (prevents connection contention).
    const previous = activeProject
    setActiveProject(null)

    try {
      const meta = await connectProjectWithContext(path)
      if (adding) {
        setProjects(prev => [...prev.filter(p => p.project_path !== meta.project_path), meta])
        setAddingPath('')
        setDiscoveredRigs(null)
        setShowAdd(false)
        setOpen(false)
        try {
          const store = await load('app.json')
          const saved = await store.get<ProjectMeta[]>('saved-projects') ?? []
          await store.set('saved-projects', [...saved.filter(p => p.project_path !== meta.project_path), meta])
          if (isSshProject(meta.project_path)) {
            const sshSaved = await store.get<ProjectMeta[]>('ssh-projects') ?? []
            await store.set('ssh-projects', [...sshSaved.filter(p => p.project_path !== meta.project_path), meta])
          }
          await store.save()
        } catch (e) {
          console.warn('Could not save project', e)
        }
      }
      // Reset all project-scoped UI state
      setHashState({
        view: undefined,
        taskId: undefined,
        processId: undefined,
        symbolId: undefined,
        impactSymbol: undefined,
        filters: { status: ['open', 'in_progress'] },
        groupBy: null,
        healthTab: undefined,
        workspaceScope: undefined,
      })
      useWorkspaceStore.getState().resetAll()
      writeGroupBy(null)
      // Release the previous project's pool; fire-and-forget
      if (previous && previous !== meta.project_path) {
        commands.disconnectProject(previous)
      }
    } catch (e) {
      console.error('Failed to connect:', e)
      setConnectError(parseConnectError(e))
      // Restore previous project so the user is not stranded
      setActiveProject(previous, activeProjectId)
    } finally {
      setConnecting(false)
    }
  }

  const addProject = (path = addingPath.trim()) => {
    if (path && !connecting) void switchProject(path, true)
  }

  const discoverRigs = async () => {
    const trimmed = addingPath.trim()
    setConnecting(true)
    setConnectError(null)
    setDiscoveredRigs(null)
    try {
      const rigs = isWslProject(trimmed)
        ? await unwrap(commands.listWslCityRigs(trimmed))
        : await unwrap(commands.listSshCityRigs(trimmed))
      setDiscoveredRigs(rigs)
    } catch (e) {
      setConnectError(parseConnectError(e))
    } finally {
      setConnecting(false)
    }
  }

  return (
    <div ref={ref} className="relative">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(o => !o)}
        className="h-auto px-2.5 py-1 text-(--color-fg)"
        disabled={connecting}
      >
        <span className="font-medium">{connecting ? '…' : activeProject ? `Project: ${activeName}` : activeName}</span>
        <Icon name="ChevronDown" size="sm" className="text-(--color-fg-subtle)" />
      </Button>

      {connectError && (!open || !showAdd) && (
        <div className="absolute top-full left-0 mt-1 text-xs text-red-400 bg-(--color-surface) border border-red-800 rounded px-2 py-1.5 z-50 max-w-xs whitespace-pre-wrap">
          {connectError}
        </div>
      )}

      {open && (
        <div className="absolute top-full left-0 mt-1 w-64 bg-(--color-surface) border border-(--color-border-strong) rounded-lg shadow-xl z-50 py-1">
          {projects.length === 0 && (
            <div className="px-3 py-2 text-xs text-(--color-fg-subtle)">No projects found</div>
          )}
          {projects.map(p => {
            const origin = projectOriginTag(p.project_path)
            return (
              <Button
                key={p.project_path}
                variant="ghost"
                size="sm"
                onClick={() => switchProject(p.project_path)}
                title={p.project_path}
                className={[
                  'h-auto w-full justify-between gap-2 rounded-none px-3 py-2 text-left',
                  p.project_path === activeProject ? 'text-blue-400' : 'text-(--color-fg)',
                ].join(' ')}
              >
                <span className="truncate">{p.name}</span>
                <span className="flex items-center gap-1.5 flex-shrink-0">
                  {origin && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-(--color-surface-hi) text-(--color-fg-subtle)">
                      {origin}
                    </span>
                  )}
                  {p.project_path === activeProject && (
                    <Icon name="Check" size="sm" />
                  )}
                </span>
              </Button>
            )
          })}

          <div className="border-t border-(--color-border) mt-1 pt-1">
            {showAdd ? (
              <div className="px-2 py-1.5 space-y-2">
                <label htmlFor="project-address" className="block text-xs text-(--color-fg-muted)">Project path, WSL path, or SSH address</label>
                <input
                  id="project-address"
                  value={addingPath}
                  onChange={e => { setAddingPath(e.target.value); setDiscoveredRigs(null); setConnectError(null) }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') addProject()
                    if (e.key === 'Escape') setShowAdd(false)
                  }}
                  placeholder="\\wsl.localhost\Ubuntu\home\user\project"
                  className="w-full bg-(--color-surface-hi) border border-(--color-border-strong) rounded px-2 py-1 text-xs text-(--color-fg) outline-none focus:border-blue-500"
                />
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="primary" size="xs" onClick={() => addProject()} disabled={connecting || !addingPath.trim()}>
                    Open project
                  </Button>
                  {(isSshProject(addingPath.trim()) || isWslProject(addingPath.trim())) && (
                    <Button variant="secondary" size="xs" onClick={discoverRigs} disabled={connecting}>
                      Find Gas City rigs
                    </Button>
                  )}
                </div>
                {connectError && <p role="alert" className="text-xs text-red-400 break-words">{connectError}</p>}
                {discoveredRigs && (
                  <div className="max-h-52 overflow-y-auto">
                    {discoveredRigs.length === 0 && <p className="text-xs text-(--color-fg-muted)">No initialized Beads rigs</p>}
                    {discoveredRigs.map(rig => (
                      <Button key={rig.project_path} variant="ghost" size="xs" onClick={() => addProject(rig.project_path)} disabled={connecting}
                        className="flex w-full justify-start" title={rig.project_path}>
                        {rig.name}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowAdd(true)}
                className="h-auto w-full justify-start rounded-none px-3 py-2 text-xs"
              >
                + Add project…
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
