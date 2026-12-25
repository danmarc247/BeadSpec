import type { ActiveFilters } from '../filterParser'
import { projectOriginTag } from '../projectPath'

export interface SwitchableProject {
  name: string
  project_path: string
}

/** 1. Case-insensitive project filter matching name, path, or origin tag (SSH / WSL). */
export function filterProjects<T extends SwitchableProject>(projects: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...projects]
  return projects.filter(project => {
    const origin = projectOriginTag(project.project_path) ?? ''
    return (
      project.name.toLowerCase().includes(needle)
      || project.project_path.toLowerCase().includes(needle)
      || origin.toLowerCase().includes(needle)
    )
  })
}

/** 2. Formats a copyable issue reference in plain text or Markdown style. */
export function formatIssueReference(
  id: string,
  title: string,
  style: 'plain' | 'markdown' = 'plain',
): string {
  const cleanTitle = title.trim()
  if (!cleanTitle) return id
  return style === 'markdown' ? `\`${id}\` — ${cleanTitle}` : `${id}: ${cleanTitle}`
}

export interface ActiveFilterSummary {
  count: number
  dimensions: string[]
  summary: string
}

/** 3. Summarizes active filter count and dimension names for clear reset affordances. */
export function summarizeActiveFilters(filters: ActiveFilters): ActiveFilterSummary {
  let count = 0
  const dimensions: string[] = []
  for (const [key, value] of Object.entries(filters)) {
    if (Array.isArray(value)) {
      if (value.length > 0) {
        count += value.length
        dimensions.push(key)
      }
    } else if (typeof value === 'string' && value.trim().length > 0) {
      count += 1
      dimensions.push(key)
    }
  }
  const summary = count === 0
    ? ''
    : `${count} active ${count === 1 ? 'filter' : 'filters'} (${dimensions.join(', ')})`
  return { count, dimensions, summary }
}

export interface PaletteEmptyRecovery {
  broadenedQuery: string | null
  broadenLabel: string | null
  canClear: boolean
}

/** 4. Computes recovery actions when a Command Palette query has zero results. */
export function paletteEmptyAction(
  query: string,
  scope: 'actions' | 'issues' | null,
): PaletteEmptyRecovery {
  const trimmed = query.trim()
  if (!trimmed) {
    return { broadenedQuery: null, broadenLabel: null, canClear: false }
  }
  if (scope) {
    const bare = trimmed.slice(1).trim()
    if (bare) {
      return {
        broadenedQuery: bare,
        broadenLabel: `Search everything for “${bare}”`,
        canClear: true,
      }
    }
  }
  return { broadenedQuery: null, broadenLabel: null, canClear: true }
}

/** 6. Builds an informative tooltip & aria-label for truncated issue breadcrumbs. */
export function formatBreadcrumbLabel(id: string, title?: string): string {
  const clean = title?.trim()
  if (!clean || clean === id) return id
  return `${id} — ${clean}`
}

/** 8. Deterministic, human-readable relative timestamp for status summaries. */
export function formatRelativeWhen(iso: string, nowMs: number = Date.now()): string {
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return ''
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000))
  if (diffSec < 60) return 'just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'yesterday'
  return `${diffDays}d ago`
}
