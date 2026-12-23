import { describe, expect, it } from 'vitest'
import {
  getVisibleViews,
  resolveBestView,
  viewSelectionState,
  type ViewCapabilities,
} from './viewSelection'

const FULL_CAPS: ViewCapabilities = {
  has_beads: true,
  has_openspec: true,
  has_gas_city: true,
  has_gitnexus: true,
  has_git: true,
}

const OPENSPEC_ONLY: ViewCapabilities = {
  has_beads: false,
  has_openspec: true,
  has_gas_city: false,
  has_gitnexus: false,
  has_git: false,
}

const GASCITY_ONLY: ViewCapabilities = {
  has_beads: false,
  has_openspec: false,
  has_gas_city: true,
  has_gitnexus: false,
  has_git: false,
}

describe('viewSelectionState', () => {
  it('clears stale memory namespace when Memory is selected from top navigation', () => {
    expect(viewSelectionState('memory')).toEqual({
      view: 'memory',
      memoryNamespace: undefined,
    })
  })

  it('keeps non-memory view selections scoped to the selected view only', () => {
    expect(viewSelectionState('activity')).toEqual({ view: 'activity' })
  })
})

describe('getVisibleViews & resolveBestView', () => {
  it('hides OpenSpec, Gas City, and Code flows when their global toggles are disabled', () => {
    const views = getVisibleViews({
      hasProject: true,
      openspecEnabled: false,
      gasCityEnabled: false,
      gitCodeViewsEnabled: false,
      rufloAvailable: false,
      capabilities: FULL_CAPS,
    })
    const ids = views.map(v => v.id)
    expect(ids).not.toContain('changes')
    expect(ids).not.toContain('gascity')
    expect(ids).not.toContain('processes')
    expect(ids).toEqual(['needs-you', 'all', 'focus', 'ready', 'progress', 'health', 'activity'])
  })

  it('hides Beads-only views in OpenSpec-only workspaces and lands on OpenSpec', () => {
    const views = getVisibleViews({
      hasProject: true,
      openspecEnabled: true,
      gasCityEnabled: true,
      gitCodeViewsEnabled: true,
      rufloAvailable: false,
      capabilities: OPENSPEC_ONLY,
    })
    const ids = views.map(v => v.id)
    expect(ids).toEqual(['needs-you', 'progress', 'activity', 'changes'])
    expect(resolveBestView(views, { capabilities: OPENSPEC_ONLY, preset: 'developer' })).toBe('changes')
  })

  it('hides Beads-only views in Gas City-only workspaces and lands on Gas City', () => {
    const views = getVisibleViews({
      hasProject: true,
      openspecEnabled: true,
      gasCityEnabled: true,
      gitCodeViewsEnabled: true,
      rufloAvailable: false,
      capabilities: GASCITY_ONLY,
    })
    const ids = views.map(v => v.id)
    expect(ids).toEqual(['needs-you', 'activity', 'gascity'])
    expect(resolveBestView(views, { capabilities: GASCITY_ONLY, preset: 'developer' })).toBe('gascity')
  })

  it('prefers Progress when redirecting in PM Mode and All in Developer Mode', () => {
    const views = getVisibleViews({
      hasProject: true,
      openspecEnabled: true,
      gasCityEnabled: true,
      gitCodeViewsEnabled: false,
      rufloAvailable: false,
      capabilities: FULL_CAPS,
    })
    expect(resolveBestView(views, { capabilities: FULL_CAPS, preset: 'pm' })).toBe('progress')
    expect(resolveBestView(views, { capabilities: FULL_CAPS, preset: 'developer' })).toBe('all')
  })
})
