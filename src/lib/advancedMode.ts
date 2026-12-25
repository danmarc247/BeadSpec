import type { TopLevelView } from './tabs'
import type { SettingsPageId } from '../components/settings/pages'

/**
 * Power-user, diagnostics, and low-level plumbing views that stay hidden from the
 * sidebar when Advanced mode is off (still reachable via Command Palette or links).
 */
export const ADVANCED_VIEWS: ReadonlySet<TopLevelView> = new Set<TopLevelView>([
  'health',
  'activity',
  'memory',
  'processes',
  'past-sessions',
])

/**
 * Low-level settings pages hidden from the Settings sidebar when Advanced mode is off
 * (still reachable via Settings search or direct links).
 */
export const ADVANCED_SETTINGS_PAGES: ReadonlySet<SettingsPageId> = new Set<SettingsPageId>([
  'integrations',
  'environments',
  'remote',
  'paths',
])

export function isAdvancedView(id: TopLevelView): boolean {
  return ADVANCED_VIEWS.has(id)
}

export function isAdvancedSettingsPage(id: SettingsPageId): boolean {
  return ADVANCED_SETTINGS_PAGES.has(id)
}
