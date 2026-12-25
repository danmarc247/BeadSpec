import { describe, expect, it } from 'vitest'
import { ADVANCED_SETTINGS_PAGES, ADVANCED_VIEWS, isAdvancedSettingsPage, isAdvancedView } from './advancedMode'

describe('advancedMode', () => {
  it('classifies power-user views as advanced and keeps core work/planning views visible', () => {
    for (const id of ['health', 'activity', 'memory', 'processes', 'past-sessions'] as const) {
      expect(isAdvancedView(id)).toBe(true)
    }
    for (const id of ['needs-you', 'all', 'focus', 'ready', 'board', 'progress', 'costs', 'changes', 'gascity', 'tracker'] as const) {
      expect(isAdvancedView(id)).toBe(false)
    }
    expect(ADVANCED_VIEWS.size).toBe(5)
  })

  it('classifies low-level settings pages as advanced and keeps everyday pages visible', () => {
    for (const id of ['integrations', 'environments', 'remote', 'paths'] as const) {
      expect(isAdvancedSettingsPage(id)).toBe(true)
    }
    for (const id of ['view', 'appearance', 'notifications', 'capture', 'tools', 'sources', 'agents', 'editor', 'credits'] as const) {
      expect(isAdvancedSettingsPage(id)).toBe(false)
    }
    expect(ADVANCED_SETTINGS_PAGES.size).toBe(4)
  })
})
