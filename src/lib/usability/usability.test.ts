import { describe, expect, it } from 'vitest'
import {
  filterProjects,
  formatBreadcrumbLabel,
  formatIssueReference,
  formatRelativeWhen,
  paletteEmptyAction,
  summarizeActiveFilters,
} from './helpers'

describe('8 usability optimization helpers (TDD)', () => {
  it('1. filters projects by name, path, or origin tag case-insensitively', () => {
    const list = [
      { name: 'BeadSpec', project_path: '/home/dev/BeadSpec' },
      { name: 'api-core', project_path: 'ssh://build-box/srv/api-core' },
      { name: 'web-client', project_path: 'wsl://Ubuntu/home/dev/web-client' },
    ]
    expect(filterProjects(list, '')).toHaveLength(3)
    expect(filterProjects(list, 'bead')).toEqual([list[0]])
    expect(filterProjects(list, 'SSH')).toEqual([list[1]])
    expect(filterProjects(list, 'ubuntu')).toEqual([list[2]])
    expect(filterProjects(list, 'nonexistent')).toEqual([])
  })

  it('2. formats copyable issue references in plain and markdown modes', () => {
    expect(formatIssueReference('BEADSPEC-42', 'Fix OAuth refresh timeout')).toBe(
      'BEADSPEC-42: Fix OAuth refresh timeout',
    )
    expect(formatIssueReference('BEADSPEC-42', 'Fix OAuth refresh timeout', 'markdown')).toBe(
      '`BEADSPEC-42` — Fix OAuth refresh timeout',
    )
    expect(formatIssueReference('BEADSPEC-42', '   ')).toBe('BEADSPEC-42')
  })

  it('3. summarizes active filters with exact count and readable dimension names', () => {
    expect(summarizeActiveFilters({})).toEqual({ count: 0, dimensions: [], summary: '' })
    expect(
      summarizeActiveFilters({
        status: ['open', 'in_progress'],
        priority: ['1'],
        search: 'dolt',
      }),
    ).toEqual({
      count: 4,
      dimensions: ['status', 'priority', 'search'],
      summary: '4 active filters (status, priority, search)',
    })
    expect(summarizeActiveFilters({ search: '   ' })).toEqual({ count: 0, dimensions: [], summary: '' })
  })

  it('4. provides actionable recovery suggestions for empty Command Palette searches', () => {
    expect(paletteEmptyAction('>missing', 'actions')).toEqual({
      broadenedQuery: 'missing',
      broadenLabel: 'Search everything for “missing”',
      canClear: true,
    })
    expect(paletteEmptyAction('#missing', 'issues')).toEqual({
      broadenedQuery: 'missing',
      broadenLabel: 'Search everything for “missing”',
      canClear: true,
    })
    expect(paletteEmptyAction('missing', null)).toEqual({
      broadenedQuery: null,
      broadenLabel: null,
      canClear: true,
    })
    expect(paletteEmptyAction('', null)).toEqual({
      broadenedQuery: null,
      broadenLabel: null,
      canClear: false,
    })
  })

  it('6. formats full breadcrumb tooltip and accessible label without duplication', () => {
    expect(formatBreadcrumbLabel('BEADSPEC-7', 'Add web companion')).toBe(
      'BEADSPEC-7 — Add web companion',
    )
    expect(formatBreadcrumbLabel('BEADSPEC-7', undefined)).toBe('BEADSPEC-7')
    expect(formatBreadcrumbLabel('BEADSPEC-7', 'BEADSPEC-7')).toBe('BEADSPEC-7')
  })

  it('8. formats human-readable relative timestamps deterministically', () => {
    const now = Date.parse('2026-12-25T22:00:00Z')
    expect(formatRelativeWhen('2026-12-25T21:59:40Z', now)).toBe('just now')
    expect(formatRelativeWhen('2026-12-25T21:55:00Z', now)).toBe('5m ago')
    expect(formatRelativeWhen('2026-12-25T19:00:00Z', now)).toBe('3h ago')
    expect(formatRelativeWhen('2026-12-24T20:00:00Z', now)).toBe('yesterday')
    expect(formatRelativeWhen('2026-12-20T10:00:00Z', now)).toBe('5d ago')
    expect(formatRelativeWhen('invalid-date', now)).toBe('')
  })
})
