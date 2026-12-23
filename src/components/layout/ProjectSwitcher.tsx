import { useState, useEffect, useRef } from 'react'
import { load } from '@tauri-apps/plugin-store'
import { commands, unwrap } from '../../ipc'
import type { ProjectMeta } from '../../bindings'
import { useActiveProject } from '../../hooks/useProject'
import { useSwitchProject } from '../../hooks/useSwitchProject'
import { LocalCityProjects } from '../gas-city/LocalCityProjects'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

const errorText = (e: unknown) => e instanceof Error ? e.message : String(e)

export function ProjectSwitcher() {
  const activeProject = useActiveProject()
  const openProject = useSwitchProject()
  const [open, setOpen] = useState(false)
  const [projects, setProjects] = useState<ProjectMeta[]>([])
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [addingPath, setAddingPath] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [discoveredRigs, setDiscoveredRigs] = useState<ProjectMeta[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  const activeName = projects.find(p => p.project_path === activeProject)?.name
    ?? (activeProject ? activeProject.split('/').pop() : 'No project')

  // Load projects on mount
  useEffect(() => {
    Promise.all([
      unwrap(commands.listProjects()),
      load('app.json').then(store => store.get<ProjectMeta[]>('ssh-projects')).catch(() => undefined),
    ]).then(([local, remote]) => setProjects([...local, ...(remote ?? [])])).catch(console.error)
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
    setConnectError(null)
    setConnecting(true)
    if (!adding) setOpen(false)
    try {
      const meta = await openProject(path)
      if (!meta || !adding) return
      setProjects(prev => [...prev.filter(p => p.project_path !== meta.project_path), meta])
      setAddingPath('')
      setDiscoveredRigs(null)
      setShowAdd(false)
      setOpen(false)
      if (meta.project_path.startsWith('ssh://')) {
        try {
          const store = await load('app.json')
          const saved = await store.get<ProjectMeta[]>('ssh-projects') ?? []
          await store.set('ssh-projects', [...saved.filter(p => p.project_path !== meta.project_path), meta])
          await store.save()
        } catch (e) {
          console.warn('Could not save SSH project', e)
        }
      }
    } catch (e) {
      setConnectError(errorText(e))
    } finally {
      setConnecting(false)
    }
  }

  const addProject = (path = addingPath.trim()) => {
    if (path && !connecting) void switchProject(path, true)
  }

  const discoverRigs = async () => {
    setConnecting(true)
    setConnectError(null)
    setDiscoveredRigs(null)
    try {
      setDiscoveredRigs(await unwrap(commands.listSshCityRigs(addingPath.trim())))
    } catch (e) {
      setConnectError(errorText(e))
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
          {projects.map(p => (
            <Button
              key={p.project_path}
              variant="ghost"
              size="sm"
              onClick={() => switchProject(p.project_path)}
              className={[
                'h-auto w-full justify-between rounded-none px-3 py-2 text-left',
                p.project_path === activeProject ? 'text-blue-400' : 'text-(--color-fg)',
              ].join(' ')}
            >
              <span>{p.name}</span>
              {p.project_path === activeProject && (
                <Icon name="Check" size="sm" />
              )}
            </Button>
          ))}

          <LocalCityProjects
            known={projects.map(p => p.project_path)}
            onOpen={path => void switchProject(path, true)}
          />

          <div className="border-t border-(--color-border) mt-1 pt-1">
            {showAdd ? (
              <div className="px-2 py-1.5 space-y-2">
                <label htmlFor="project-address" className="block text-xs text-(--color-fg-muted)">Project path or SSH address</label>
                <input
                  id="project-address"
                  value={addingPath}
                  onChange={e => { setAddingPath(e.target.value); setDiscoveredRigs(null); setConnectError(null) }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') addProject()
                    if (e.key === 'Escape') setShowAdd(false)
                  }}
                  placeholder="ssh://my-host/srv/project"
                  className="w-full bg-(--color-surface-hi) border border-(--color-border-strong) rounded px-2 py-1 text-xs text-(--color-fg) outline-none focus:border-blue-500"
                />
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="primary" size="xs" onClick={() => addProject()} disabled={connecting || !addingPath.trim()}>
                    Open project
                  </Button>
                  {addingPath.trim().startsWith('ssh://') && (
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
