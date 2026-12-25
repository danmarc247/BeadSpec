import { useState, useEffect, useRef } from 'react'
import { useProjectStore } from '../../hooks/useProject'
import { useAddToProjects, useProjectList } from '../../hooks/useProjectList'
import { useSwitchProject } from '../../hooks/useSwitchProject'
import { useProjectIntegrations } from '../../hooks/useProjectIntegrations'
import { openAddProject } from '../../stores/addProject'
import { errorMessage } from '../../lib/errorMessage'
import { LocalCityProjects } from '../gas-city/LocalCityProjects'
import { projectBaseName, projectOriginTag } from '../../lib/projectPath'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'

export function ProjectSwitcher() {
  const activeProject = useProjectStore(state => state.activeProject)
  const open = useProjectStore(state => state.switcherOpen)
  const setOpen = useProjectStore(state => state.setSwitcherOpen)
  const openProject = useSwitchProject()
  const { gascity: gasCity } = useProjectIntegrations(activeProject)
  const addToProjects = useAddToProjects()
  const projects = useProjectList()
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  const activeName = projects.find(p => p.project_path === activeProject)?.name
    ?? (activeProject ? projectBaseName(activeProject) : 'No project')

  // Close on outside click
  useEffect(() => {
    if (!open && !connectError) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
        setConnectError(null)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open, connectError, setOpen])

  const switchProject = async (path: string, adding = false) => {
    setConnectError(null)
    setConnecting(true)
    setOpen(false)
    try {
      await (adding ? addToProjects(path) : openProject(path))
    } catch (e) {
      setConnectError(errorMessage(e))
    } finally {
      setConnecting(false)
    }
  }

  return (
    <div ref={ref} className="relative">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(!open)}
        className="h-auto px-2.5 py-1 text-(--color-fg)"
        disabled={connecting}
      >
        <span className="font-medium">{connecting ? '…' : activeProject ? `Project: ${activeName}` : activeName}</span>
        <Icon name="ChevronDown" size="sm" className="text-(--color-fg-subtle)" />
      </Button>

      {connectError && (
        <div role="alert" className="absolute top-full left-0 mt-1 flex items-start gap-2 text-xs text-(--color-danger-fg) bg-(--color-surface) border border-(--color-danger)/40 rounded px-2.5 py-1.5 z-50 max-w-xs whitespace-pre-wrap">
          <span className="flex-1">{connectError}</span>
          <IconButton
            size="sm"
            label="Dismiss error"
            onClick={() => setConnectError(null)}
            className="shrink-0"
          >
            <Icon name="X" size="sm" />
          </IconButton>
        </div>
      )}

      {open && (
        <div className="absolute top-full left-0 mt-1 w-64 bg-(--color-surface) border border-(--color-border-strong) rounded-lg shadow-xl z-50 py-1">
          {projects.length === 0 && (
            <div className="px-3 py-2 text-xs text-(--color-fg-subtle)">No projects found</div>
          )}
          <div className="max-h-72 overflow-y-auto">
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
                  p.project_path === activeProject ? 'text-(--color-accent-text)' : 'text-(--color-fg)',
                ].join(' ')}
              >
                <span className="truncate">{p.name}</span>
                <span className="flex items-center gap-1.5 flex-shrink-0">
                  {origin && (
                    <span className="text-2xs px-1.5 py-0.5 rounded bg-(--color-surface-hi) text-(--color-fg-subtle)">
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
          </div>

          {gasCity && (
            <LocalCityProjects
              known={projects.map(p => p.project_path)}
              onOpen={path => void switchProject(path, true)}
            />
          )}

          <div className="border-t border-(--color-border) mt-1 pt-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setConnectError(null)
                setOpen(false)
                // This entry goes away with the menu, so the dialog gives the focus back to the menu button.
                ref.current?.querySelector('button')?.focus()
                openAddProject()
              }}
              className="h-auto w-full justify-start rounded-none px-3 py-2 text-xs"
            >
              + Add project…
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
