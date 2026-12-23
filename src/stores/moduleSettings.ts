import { create } from 'zustand'

export const MODULE_SETTINGS_STORAGE_KEY = 'beadspec:module-settings'

export const UPSTREAM_TRACKERS = ['none', 'linear', 'jira', 'github', 'gitlab'] as const
export type UpstreamTracker = (typeof UPSTREAM_TRACKERS)[number]

export const WORKSPACE_PRESETS = ['developer', 'pm', 'custom'] as const
export type WorkspacePreset = (typeof WORKSPACE_PRESETS)[number]

/** Who uses this window. Decides the wording and the first view; modules only decide what is shown. */
export type WorkspaceRole = 'manager' | 'developer'

export interface StorageLike {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

export interface PersistedModuleSettings {
  enableOpenSpec: boolean
  enableGasCity: boolean
  enableGitCodeViews: boolean
  enableUpstreamTracker: boolean
  upstreamTracker: UpstreamTracker
  preset: WorkspacePreset
  /** Set by choosing a preset, and kept when single modules are switched. */
  role: WorkspaceRole
}

export interface ModuleSettingsState extends PersistedModuleSettings {
  setEnableOpenSpec: (enabled: boolean) => void
  setEnableGasCity: (enabled: boolean) => void
  setEnableGitCodeViews: (enabled: boolean) => void
  setEnableUpstreamTracker: (enabled: boolean) => void
  setUpstreamTracker: (tracker: UpstreamTracker) => void
  applyPreset: (preset: 'pm' | 'developer') => void
  reset: () => void
}

export const DEFAULT_MODULE_SETTINGS: PersistedModuleSettings = {
  enableOpenSpec: true,
  enableGasCity: true,
  enableGitCodeViews: true,
  enableUpstreamTracker: false,
  upstreamTracker: 'none',
  preset: 'developer',
  role: 'developer',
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

function isValidTracker(value: unknown): value is UpstreamTracker {
  return typeof value === 'string' && (UPSTREAM_TRACKERS as readonly string[]).includes(value)
}

function isValidPreset(value: unknown): value is WorkspacePreset {
  return typeof value === 'string' && (WORKSPACE_PRESETS as readonly string[]).includes(value)
}

/** Older versions stored no role. Their preset names it, and "custom" never said who it was. */
function readRole(preset: WorkspacePreset, stored: unknown): WorkspaceRole {
  if (preset === 'custom') return stored === 'manager' ? 'manager' : 'developer'
  return preset === 'pm' ? 'manager' : 'developer'
}

function isStorageLike(candidate: unknown): candidate is StorageLike {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof (candidate as Partial<StorageLike>).getItem === 'function' &&
    typeof (candidate as Partial<StorageLike>).setItem === 'function'
  )
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null
    return isStorageLike(window.localStorage) ? window.localStorage : null
  } catch {
    return null
  }
}

export function readPersistedModuleSettings(
  storage: StorageLike | null = getDefaultStorage(),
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
    const upstreamTracker = isValidTracker(record.upstreamTracker)
      ? record.upstreamTracker
      : DEFAULT_MODULE_SETTINGS.upstreamTracker
    const rawEnableUpstream = typeof record.enableUpstreamTracker === 'boolean'
      ? record.enableUpstreamTracker
      : upstreamTracker !== 'none'
    const resolvedTracker: UpstreamTracker = rawEnableUpstream ? upstreamTracker : 'none'
    const enableUpstreamTracker = resolvedTracker !== 'none'
    const preset = isValidPreset(record.preset) ? record.preset : DEFAULT_MODULE_SETTINGS.preset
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
      enableUpstreamTracker,
      upstreamTracker: resolvedTracker,
      preset,
      role: readRole(preset, record.role),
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
    storage.setItem(MODULE_SETTINGS_STORAGE_KEY, JSON.stringify(value))
  } catch {
    // Ignore quota or storage-denied errors so module toggles keep working in memory.
  }
}

function pickPersisted(state: ModuleSettingsState): PersistedModuleSettings {
  return {
    enableOpenSpec: state.enableOpenSpec,
    enableGasCity: state.enableGasCity,
    enableGitCodeViews: state.enableGitCodeViews,
    enableUpstreamTracker: state.enableUpstreamTracker,
    upstreamTracker: state.upstreamTracker,
    preset: state.preset,
    role: state.role,
  }
}

export function createModuleSettingsStore(storageOverride?: StorageLike | null) {
  const resolveStorage = () => (storageOverride !== undefined ? storageOverride : getDefaultStorage())
  const initial = readPersistedModuleSettings(resolveStorage())

  return create<ModuleSettingsState>((set, get) => {
    const commit = (patch: Partial<PersistedModuleSettings>) => {
      const next: PersistedModuleSettings = { ...pickPersisted(get()), ...patch }
      set(next)
      writePersistedModuleSettings(next, resolveStorage())
    }

    return {
      ...initial,
      setEnableOpenSpec: (enabled) => commit({ enableOpenSpec: enabled, preset: 'custom' }),
      setEnableGasCity: (enabled) => commit({ enableGasCity: enabled, preset: 'custom' }),
      setEnableGitCodeViews: (enabled) => commit({ enableGitCodeViews: enabled, preset: 'custom' }),
      setEnableUpstreamTracker: (enabled) => commit({
        enableUpstreamTracker: enabled,
        upstreamTracker: enabled ? get().upstreamTracker : 'none',
      }),
      setUpstreamTracker: (tracker) => commit({
        upstreamTracker: tracker,
        enableUpstreamTracker: tracker !== 'none',
      }),
      applyPreset: (preset) => {
        if (preset === 'pm') {
          commit({
            enableGitCodeViews: false,
            enableOpenSpec: true,
            enableGasCity: true,
            preset: 'pm',
            role: 'manager',
          })
        } else {
          commit({
            enableGitCodeViews: true,
            enableOpenSpec: true,
            enableGasCity: true,
            preset: 'developer',
            role: 'developer',
          })
        }
      },
      reset: () => commit({ ...DEFAULT_MODULE_SETTINGS }),
    }
  })
}

export const useModuleSettingsStore = createModuleSettingsStore()

/** Whether to show Git, pull request and code details. */
export const useGitViews = () => useModuleSettingsStore(state => state.enableGitCodeViews)
