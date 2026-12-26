import { useState, useEffect, useMemo, useRef, type KeyboardEvent } from 'react'
import { useProjectStore } from '../../hooks/useProject'
import { useAddToProjects, useProjectList } from '../../hooks/useProjectList'
import { useSwitchProject } from '../../hooks/useSwitchProject'
import { useProjectIntegrations } from '../../hooks/useProjectIntegrations'
import { openAddProject } from '../../stores/addProject'
import { isWebCompanionBrowser } from '../../lib/ipcTransport'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { filterProjects } from '../../lib/usability/helpers'
import { LocalCityProjects } from '../gas-city/LocalCityProjects'
import { projectBaseName, projectOriginTag } from '../../lib/projectPath'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'

export function ProjectSwitcher({ compact = false }: { compact?: boolean }) {
  const browser = isWebCompanionBrowser()
  const activeProject = useProjectStore(state => state.activeProject)
  const open = useProjectStore(state => state.switcherOpen)
  const setOpen = useProjectStore(state => state.setSwitcherOpen)
  const openProject = useSwitchProject()
  const { gascity: gasCity } = useProjectIntegrations(activeProject)
  const addToProjects = useAddToProjects()
  const projects = useProjectList()
  const [connecting, setConnecting] = useState(false)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [projectQuery, setProjectQuery] = useState('')
  const [highlighted, setHighlighted] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const filteredProjects = useMemo(
    () => filterProjects(projects, projectQuery),
    [projects, projectQuery],
  )
  const activeIndex = filteredProjects.length > 0 ? Math.min(highlighted, filteredProjects.length - 1) : -1

  const closeMenu = (restoreFocus = false) => {
    setOpen(false)
    setProjectQuery('')
    setHighlighted(0)
    if (restoreFocus) triggerRef.current?.focus()
  }

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      closeMenu(true)
    } else if (event.key === 'ArrowDown' && filteredProjects.length > 0) {
      event.preventDefault()
      setHighlighted(prev => (prev + 1) % filteredProjects.length)
    } else if (event.key === 'ArrowUp' && filteredProjects.length > 0) {
      event.preventDefault()
      setHighlighted(prev => (prev - 1 + filteredProjects.length) % filteredProjects.length)
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault()
      void switchProject(filteredProjects[activeIndex].project_path)
    }
  }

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
    <div ref={ref} className={cn('relative', compact && 'min-w-0 flex-1')}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="sm"
        onClick={() => {
          if (open) closeMenu()
          else setOpen(true)
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={activeProject ? `Project: ${activeName}` : undefined}
        className={cn('h-auto min-h-(--target-min) px-2.5 py-1 text-(--color-fg)', compact && 'w-full justify-start px-1 text-sm')}
        disabled={connecting}
      >
        <span className="truncate font-medium">{connecting ? '…' : activeProject && !compact ? `Project: ${activeName}` : activeName}</span>
        <Icon name="ChevronDown" size="sm" className="shrink-0 text-(--color-fg-subtle)" />
      </Button>

      {connectError && (
        <div role="alert" className="absolute top-full left-0 mt-1 flex w-[calc(100vw-1rem)] items-start gap-2 text-xs text-(--color-danger-fg) bg-(--color-surface) border border-(--color-danger)/40 rounded px-2.5 py-1.5 z-50 max-w-xs whitespace-pre-wrap">
          <span className="min-w-0 flex-1 wrap-anywhere">{connectError}</span>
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
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- keyboard navigation for the project picker dialog
        <div
          role="dialog"
          aria-label="Projects"
          tabIndex={-1}
          onKeyDown={onMenuKeyDown}
          className={cn('absolute top-full left-0 mt-1 w-64 bg-(--color-surface) border border-(--color-border-strong) rounded-lg shadow-xl z-50 py-1',
            compact && 'max-h-[60dvh] w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain',
          )}
        >
          {projects.length >= 4 && (
            <div className="border-b border-(--color-border) px-2 py-2">
              <input
                ref={el => { if (el && open && !compact) el.focus() }}
                type="search"
                value={projectQuery}
                onChange={e => {
                  setProjectQuery(e.target.value)
                  setHighlighted(0)
                }}
                placeholder="Filter projects…"
                aria-label="Filter projects"
                className="h-(--control-h-sm) w-full rounded-sm border border-(--color-border-control) bg-(--color-bg) px-2 text-xs text-(--color-fg) placeholder:text-(--color-fg-subtle) focus:border-(--color-accent-text) focus:outline-none"
              />
            </div>
          )}
          {filteredProjects.length === 0 && (
            <div className="px-3 py-2 text-xs text-(--color-fg-subtle)">
              {projects.length === 0 ? 'No projects found' : 'No matching projects'}
            </div>
          )}
          <div className="max-h-72 overflow-y-auto">
          {filteredProjects.map((p, idx) => {
            const origin = projectOriginTag(p.project_path)
            return (
              <Button
                key={p.project_path}
                variant="ghost"
                size="sm"
                onMouseEnter={() => setHighlighted(idx)}
                onClick={() => switchProject(p.project_path)}
                title={p.project_path}
                className={[
                  'h-auto min-h-(--target-min) w-full justify-between gap-2 rounded-none px-3 py-2 text-left',
                  idx === activeIndex && projectQuery ? 'bg-(--color-surface-hi)' : '',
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

          {gasCity && !browser && (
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
                if (browser) return window.location.assign('/observer')
                setConnectError(null)
                setOpen(false)
                // This entry goes away with the menu, so the dialog gives the focus back to the menu button.
                ref.current?.querySelector('button')?.focus()
                openAddProject()
              }}
              className="h-auto min-h-(--target-min) w-full justify-start rounded-none px-3 py-2 text-xs"
            >
              {browser ? 'All projects' : '+ Add project…'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
