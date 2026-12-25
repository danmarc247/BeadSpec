import { create } from 'zustand'
import { useActiveProject } from '../hooks/useProject'
import { isIntegrationEnabled } from '../lib/projectGovernance'
import { browserStorage, type StorageLike } from '../lib/storage'
import { readHidden, type TabKey } from '../lib/tabs'
import { useSettingsSnapshot } from './settingsStore'

export const MODULE_SETTINGS_STORAGE_KEY = 'beadspec:module-settings'

export const WORKSPACE_PRESETS = ['developer', 'pm', 'custom'] as const
export type WorkspacePreset = (typeof WORKSPACE_PRESETS)[number]

/** Who uses this window. Decides the wording and the first view; modules only decide what is shown. */
export type WorkspaceRole = 'manager' | 'developer'

export interface PersistedModuleSettings {
  enableOpenSpec: boolean
  enableGasCity: boolean
  enableGitCodeViews: boolean
  preset: WorkspacePreset
  /** Set by choosing a preset, and kept when single modules are switched. */
  role: WorkspaceRole
  /** Single tabs that were switched off. A tab is on offer when its part is on and it is not listed here. */
  hidden: TabKey[]
}

export interface ModuleSettingsState extends PersistedModuleSettings {
  setEnableOpenSpec: (enabled: boolean) => void
  setEnableGasCity: (enabled: boolean) => void
  setEnableGitCodeViews: (enabled: boolean) => void
  setTabHidden: (tab: TabKey, hidden: boolean) => void
  /** The usual parts and tabs of a role. */
  applyPreset: (preset: 'pm' | 'developer') => void
  reset: () => void
}

export const DEFAULT_MODULE_SETTINGS: PersistedModuleSettings = {
  enableOpenSpec: true,
  enableGasCity: true,
  enableGitCodeViews: true,
  preset: 'developer',
  role: 'developer',
  hidden: [],
}

/** The board says little to a manager: agents move the cards every few minutes, and Progress answers more. */
const HIDDEN_FROM_MANAGERS: TabKey[] = ['view.board']

/** Raised with every new tab that a role starts without, so that it is hidden once and stays on after that. */
export const TABS_VERSION = 2

const USUAL: Record<WorkspaceRole, PersistedModuleSettings> = {
  developer: DEFAULT_MODULE_SETTINGS,
  manager: { ...DEFAULT_MODULE_SETTINGS, enableGitCodeViews: false, preset: 'pm', role: 'manager', hidden: HIDDEN_FROM_MANAGERS },
}

function withPreset(settings: PersistedModuleSettings): PersistedModuleSettings {
  const usual = USUAL[settings.role]
  const same = settings.hidden.length === usual.hidden.length && settings.hidden.every(tab => usual.hidden.includes(tab))
    && settings.enableOpenSpec === usual.enableOpenSpec
    && settings.enableGasCity === usual.enableGasCity
    && settings.enableGitCodeViews === usual.enableGitCodeViews
  return { ...settings, preset: same ? usual.preset : 'custom' }
}

const GIT_CONTEXT_PREFIXES = new Set(['branch', 'worktree', 'repo'])

/** Returns true for the filter and group keys of git-specific context labels. */
export function isGitContextKey(key: string): boolean {
  return GIT_CONTEXT_PREFIXES.has(key.toLowerCase())
}

/** Returns true for git-specific context labels (`branch:*`, `worktree:*`, `repo:*`). */
export function isGitContextLabel(label: string): boolean {
  const idx = label.indexOf(':')
  return idx > 0 && isGitContextKey(label.slice(0, idx))
}

function isValidPreset(value: unknown): value is WorkspacePreset {
  return typeof value === 'string' && (WORKSPACE_PRESETS as readonly string[]).includes(value)
}

/** Older versions stored no role. Their preset names it, and "custom" never said who it was. */
function readRole(preset: WorkspacePreset, stored: unknown): WorkspaceRole {
  if (preset === 'custom') return stored === 'manager' ? 'manager' : 'developer'
  return preset === 'pm' ? 'manager' : 'developer'
}

export function readPersistedModuleSettings(
  storage: StorageLike | null = browserStorage(),
): PersistedModuleSettings {
  if (!storage) return { ...DEFAULT_MODULE_SETTINGS }
  try {
    const raw = storage.getItem(MODULE_SETTINGS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_MODULE_SETTINGS }
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ...DEFAULT_MODULE_SETTINGS }
    }
    const record = parsed as Record<string, unknown>
    const preset = isValidPreset(record.preset) ? record.preset : DEFAULT_MODULE_SETTINGS.preset
    const role = readRole(preset, record.role)
    const hidden = readHidden(record.hidden)
    const isNewHere = role === 'manager' && record.tabs !== TABS_VERSION
    return {
      enableOpenSpec: typeof record.enableOpenSpec === 'boolean'
        ? record.enableOpenSpec
        : DEFAULT_MODULE_SETTINGS.enableOpenSpec,
      enableGasCity: typeof record.enableGasCity === 'boolean'
        ? record.enableGasCity
        : DEFAULT_MODULE_SETTINGS.enableGasCity,
      enableGitCodeViews: typeof record.enableGitCodeViews === 'boolean'
        ? record.enableGitCodeViews
        : DEFAULT_MODULE_SETTINGS.enableGitCodeViews,
      preset,
      role,
      hidden: isNewHere ? [...new Set([...hidden, ...HIDDEN_FROM_MANAGERS])] : hidden,
    }
  } catch {
    return { ...DEFAULT_MODULE_SETTINGS }
  }
}

function writePersistedModuleSettings(
  value: PersistedModuleSettings,
  storage: StorageLike | null,
): void {
  if (!storage) return
  try {
    storage.setItem(MODULE_SETTINGS_STORAGE_KEY, JSON.stringify({ ...value, tabs: TABS_VERSION }))
  } catch {
    // Ignore quota or storage-denied errors so module toggles keep working in memory.
  }
}

function pickPersisted(state: ModuleSettingsState): PersistedModuleSettings {
  return {
    enableOpenSpec: state.enableOpenSpec,
    enableGasCity: state.enableGasCity,
    enableGitCodeViews: state.enableGitCodeViews,
    preset: state.preset,
    role: state.role,
    hidden: state.hidden,
  }
}

export function createModuleSettingsStore(storageOverride?: StorageLike | null) {
  const resolveStorage = () => (storageOverride !== undefined ? storageOverride : browserStorage())
  const initial = readPersistedModuleSettings(resolveStorage())

  return create<ModuleSettingsState>((set, get) => {
    const commit = (patch: Partial<PersistedModuleSettings>) => {
      const next = withPreset({ ...pickPersisted(get()), ...patch })
      set(next)
      writePersistedModuleSettings(next, resolveStorage())
    }

    return {
      ...initial,
      setEnableOpenSpec: (enabled) => commit({ enableOpenSpec: enabled }),
      setEnableGasCity: (enabled) => commit({ enableGasCity: enabled }),
      setEnableGitCodeViews: (enabled) => commit({ enableGitCodeViews: enabled }),
      setTabHidden: (tab, hidden) => {
        const others = get().hidden.filter(key => key !== tab)
        commit({ hidden: hidden ? [...others, tab] : others })
      },
      applyPreset: (preset) => commit(USUAL[preset === 'pm' ? 'manager' : 'developer']),
      reset: () => commit({ ...DEFAULT_MODULE_SETTINGS }),
    }
  })
}

export const useModuleSettingsStore = createModuleSettingsStore()

/** Whether to show Git, pull request and code details for the active project. */
export function useGitViews(): boolean {
  const enableGitCodeViews = useModuleSettingsStore(state => state.enableGitCodeViews)
  const settings = useSettingsSnapshot(state => state.settings)
  const project = useActiveProject()
  return isIntegrationEnabled(settings, project, 'git', { enableGitCodeViews })
}
