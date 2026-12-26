import { describe, expect, it } from 'vitest'
import {
  chooseViews,
  getAvailableViews,
  resolveBestView,
  viewSelectionState,
  type ViewCapabilities,
  type ViewContext,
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

const context = (more: Partial<ViewContext> = {}): ViewContext => ({
  hasProject: true, openspecEnabled: true, gasCityEnabled: true, gitCodeViewsEnabled: true,
  rufloEnabled: true, rufloAvailable: true, role: 'developer', capabilities: FULL_CAPS, ...more,
})
const choose = (more: Partial<ViewContext> = {}, requested?: Parameters<typeof chooseViews>[1]['requested'], hidden: Parameters<typeof chooseViews>[1]['hidden'] = []) =>
  chooseViews(context(more), { requested, hidden })
const ids = (views: ReadonlyArray<{ id: string }>) => views.map(view => view.id)

describe('the views on offer', () => {
  it('limits browser navigation and falls back from desktop links', () => {
    const browser = choose({ browser: true, advancedMode: true }, 'activity')
    expect(browser.activeView).toBe('all')
    expect(ids(browser.reachable).sort()).toEqual(['all', 'board', 'changes', 'costs', 'focus', 'gascity', 'needs-you', 'progress', 'ready'])
    expect(choose({ advancedMode: true }, 'activity').activeView).toBe('activity')
  })

  it('leaves out the views of a part that is off, also for links', () => {
    const off = { openspecEnabled: false, gasCityEnabled: false, gitCodeViewsEnabled: false, rufloEnabled: false }
    expect(ids(getAvailableViews(context(off)))).toEqual(['needs-you', 'all', 'focus', 'ready', 'board', 'progress', 'costs', 'health', 'activity'])
    expect(choose(off, 'changes').activeView).toBe('all')
  })

  it('keeps the views whose tool is missing, so that they can explain it', () => {
    const { views } = choose({ capabilities: { ...FULL_CAPS, has_openspec: false, has_gas_city: false, has_gitnexus: false }, rufloAvailable: false })
    expect(ids(views)).toEqual(expect.arrayContaining(['changes', 'gascity', 'processes', 'memory']))
  })

  it('lists Memory without Ruflo only for developers, and opens it for everyone', () => {
    expect(ids(choose({ rufloAvailable: false, role: 'manager' }).views)).not.toContain('memory')
    expect(choose({ rufloAvailable: false, role: 'manager' }, 'memory')).toMatchObject({ activeView: 'memory', isHidden: false })
    expect(ids(choose({ role: 'manager' }).views)).toContain('memory')
  })

  it('names the tracker, and leaves it out without one', () => {
    expect(choose({ trackerName: 'Jira' }).views.find(view => view.id === 'tracker')).toMatchObject({ id: 'tracker', label: 'Jira' })
    expect(ids(choose().reachable)).not.toContain('tracker')
  })

  it('offers the past sessions only while their search is on', () => {
    expect(ids(choose().reachable)).not.toContain('past-sessions')
    expect(choose({}, 'past-sessions').activeView).toBe('all')
    expect(choose({ sessionSearchEnabled: true }, 'past-sessions')).toMatchObject({ activeView: 'past-sessions' })
    expect(ids(getAvailableViews(context({ sessionSearchEnabled: true, hasProject: false })))).not.toContain('past-sessions')
  })

  it('lands on what a project without Beads has', () => {
    expect(ids(choose({ capabilities: OPENSPEC_ONLY }).views)).toEqual(['needs-you', 'all', 'progress', 'costs', 'activity', 'processes', 'memory', 'changes', 'gascity'])
    expect(choose({ capabilities: OPENSPEC_ONLY }).activeView).toBe('changes')
    expect(choose({ capabilities: GASCITY_ONLY }).activeView).toBe('gascity')
    expect(choose({ capabilities: { ...OPENSPEC_ONLY, has_openspec: false } }).activeView).toBe('all')
  })

  it('opens the issue views of a project without Beads only on request', () => {
    expect(choose({ capabilities: OPENSPEC_ONLY }, 'health').activeView).toBe('health')
    expect(choose({ capabilities: OPENSPEC_ONLY }, 'all').activeView).toBe('all')
  })

  it('hides advanced views from the sidebar when advancedMode is false, while keeping them reachable', () => {
    const standard = choose({ advancedMode: false })
    expect(ids(standard.listed)).not.toEqual(expect.arrayContaining(['health', 'activity', 'memory', 'processes']))
    expect(ids(standard.listed)).toEqual(expect.arrayContaining(['needs-you', 'all', 'progress', 'costs', 'changes', 'gascity']))
    expect(choose({ advancedMode: false }, 'health').activeView).toBe('health')
  })

  it('collapses All, Focus, Ready, and Board under one Work entry when unifiedWorkNav is true', () => {
    const unified = choose({ unifiedWorkNav: true }, 'ready')
    expect(unified.activeView).toBe('ready')
    expect(unified.isHidden).toBe(false)
    expect(ids(unified.views)).toContain('all')
    expect(ids(unified.views)).not.toContain('focus')
    expect(ids(unified.views)).not.toContain('ready')
    expect(ids(unified.views)).not.toContain('board')
    expect(unified.views.find(view => view.id === 'all')?.label).toBe('Work')
    expect(ids(unified.reachable)).toEqual(expect.arrayContaining(['all', 'focus', 'ready', 'board']))
  })

  it('calls the work area Documents while plan documents are open without Beads', () => {
    const label = (more: Partial<ViewContext>) => choose({ capabilities: OPENSPEC_ONLY, ...more }).views.find(view => view.id === 'all')?.label
    expect(label({})).toBe('All')
    expect(label({ hasOpenDocuments: true })).toBe('Documents')
  })

  it('prefers Progress for managers and All for developers', () => {
    const { views } = choose()
    expect(resolveBestView(views, { capabilities: FULL_CAPS, role: 'manager' })).toBe('progress')
    expect(resolveBestView(views, { capabilities: FULL_CAPS, role: 'developer' })).toBe('all')
  })
})

describe('hidden views', () => {
  it('are not in the navigation, but stay in reach', () => {
    const { views, reachable } = choose({}, undefined, ['view.focus', 'view.gascity'])
    expect(ids(views)).not.toEqual(expect.arrayContaining(['focus']))
    expect(ids(views)).not.toContain('gascity')
    expect(ids(reachable)).toEqual(expect.arrayContaining(['focus', 'gascity']))
  })

  it('are listed in their place while they are open', () => {
    const { views, activeView, isHidden } = choose({}, 'focus', ['view.focus'])
    expect(ids(views).slice(0, 4)).toEqual(['needs-you', 'all', 'focus', 'ready'])
    expect({ activeView, isHidden }).toEqual({ activeView: 'focus', isHidden: true })
  })

  it('are not the first page of the window', () => {
    expect(choose({}, undefined, ['view.all']).activeView).toBe('needs-you')
    expect(choose({ role: 'manager' }, undefined, ['view.all']).activeView).toBe('progress')
  })

  it('never leave the navigation empty, whatever the project lacks', () => {
    const all = ids(getAvailableViews(context())).map(id => `view.${id}`) as Parameters<typeof chooseViews>[1]['hidden']
    const { views, activeView } = choose({}, undefined, all)
    expect(ids(views)).toEqual(['needs-you'])
    expect(activeView).toBe('needs-you')
  })
})
