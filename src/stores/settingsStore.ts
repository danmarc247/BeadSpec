import { emit } from '@tauri-apps/api/event'
import { getStore } from '../lib/storeCache'
import { create } from 'zustand'
import { readEnvironmentIds } from '../lib/agentEnvironments/open'
import type { EnvironmentId } from '../lib/agentEnvironments/types'
import { readEditorChoice } from '../lib/editorChoice'
import {
  readProjectExtensions,
  readProjectIntegrations,
  readProjectPermissions,
  type ProjectExtensionsMap,
  type ProjectIntegrationsMap,
  type ProjectPermissionsMap,
} from '../lib/projectGovernance'
import type { EditorChoice } from '../bindings'
import type { PersistedModuleSettings } from './moduleSettings'

const STORE_FILE = 'settings.json'
const STORE_KEY = 'settings'
const MODULES_KEY = 'modules'

/** Messages in the app about finished work. They need Live Mode. */
export interface NotificationPrefs {
  enabled: boolean
  issues: boolean
  plans: boolean
}

export interface BinaryPaths {
  bd: string
  openspec: string
  ruflo: string
  gitnexus: string
  cass: string
}

export interface FeatureFlags {
  openspec: boolean
  ruflo: boolean
}

export interface TooltipPrefs {
  enabled: boolean
  delayMs: number
}

export type ThemeMode = 'system' | 'dark' | 'oled' | 'light' | 'cream'

export interface AppSettings {
  features: FeatureFlags
  binaryPaths: BinaryPaths
  actor: string
  quickCaptureShortcut: string
  theme: ThemeMode
  density: 'compact' | 'default' | 'comfortable'
  zoom: number
  notificationPrefs: NotificationPrefs
  tooltips: TooltipPrefs
  /** Whether an MCP client may choose what the window shows. */
  followMcp: boolean
  /** Opt-in: read local coding-agent token logs (~/.claude, ~/.codex, OpenCode) for Cost analysis. */
  localAgentCosts: boolean
  /** Reveal power-user views (Health, Activity, Memory, Code flows, Past sessions), advanced settings pages, and Dolt sync. */
  advancedMode: boolean
  /** Collapse All, Focus, Ready, and Board into a single Work entry in the sidebar (switching inline via the Work bar). */
  unifiedWorkNav: boolean
  /** The agent environments that "Open in" offers. BeadSpec+ does not look for the others. */
  agentEnvironments: EnvironmentId[]
  /** Look for new versions of the tools and of BeadSpec+ once a day. */
  autoCheckTools: boolean
  /** Opens files. Null until the user has chosen one. */
  editor: EditorChoice | null
  /** Explicit permission level per project path (`view_only`, `normal`, `full`). */
  projectPermissions: ProjectPermissionsMap
  /** Per-project overrides for integrations (`openspec`, `gascity`, `gitnexus`, `ruflo`, `git`, `trackers`). */
  projectIntegrations: ProjectIntegrationsMap
  /** Per-project opt-in toggles for curated extensions. */
  projectExtensions: ProjectExtensionsMap
}

export const DEFAULT_SETTINGS: AppSettings = {
  features: { openspec: true, ruflo: true },
  binaryPaths: { bd: '', openspec: '', ruflo: '', gitnexus: '', cass: '' },
  actor: 'me',
  quickCaptureShortcut: 'CmdOrCtrl+Shift+N',
  theme: 'oled',
  density: 'default',
  zoom: 1.0,
  notificationPrefs: { enabled: true, issues: true, plans: true },
  tooltips: { enabled: true, delayMs: 500 },
  followMcp: false,
  localAgentCosts: false,
  advancedMode: false,
  unifiedWorkNav: false,
  agentEnvironments: [],
  autoCheckTools: false,
  editor: null,
  projectPermissions: {},
  projectIntegrations: {},
  projectExtensions: {},
}

/** Reactive mirror of the current AppSettings for hooks outside SettingsContext (such as moduleSettings). */
export const useSettingsSnapshot = create<{ settings: AppSettings }>(() => ({
  settings: DEFAULT_SETTINGS,
}))

export function syncSettingsSnapshot(settings: AppSettings): void {
  useSettingsSnapshot.setState({ settings })
}

/** Older versions had switches without a function. Only "Global mute" still says something. */
export function readNotificationPrefs(raw: unknown): NotificationPrefs {
  const stored = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const defaults = DEFAULT_SETTINGS.notificationPrefs
  const pick = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback)
  return {
    enabled: pick(stored.enabled, stored.globalMute !== true),
    issues: pick(stored.issues, defaults.issues),
    plans: pick(stored.plans, defaults.plans),
  }
}

function getSettingsStore() {
  return getStore(STORE_FILE)
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const store = await getSettingsStore()
    const raw = await store.get<Partial<AppSettings>>(STORE_KEY)
    if (!raw) return DEFAULT_SETTINGS
    return {
      ...DEFAULT_SETTINGS,
      ...raw,
      features: { ...DEFAULT_SETTINGS.features, ...raw.features },
      binaryPaths: { ...DEFAULT_SETTINGS.binaryPaths, ...raw.binaryPaths },
      notificationPrefs: readNotificationPrefs(raw.notificationPrefs),
      tooltips: { ...DEFAULT_SETTINGS.tooltips, ...raw.tooltips },
      agentEnvironments: readEnvironmentIds(raw.agentEnvironments),
      localAgentCosts: raw.localAgentCosts === true,
      autoCheckTools: raw.autoCheckTools === true,
      editor: readEditorChoice(raw.editor),
      projectPermissions: readProjectPermissions(raw.projectPermissions),
      projectIntegrations: readProjectIntegrations(raw.projectIntegrations),
      projectExtensions: readProjectExtensions(raw.projectExtensions),
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  try {
    const store = await getSettingsStore()
    await store.set(STORE_KEY, settings)
    await store.save()
    // The backend reads the file again, for example to use a new tool path.
    await emit('settings-changed')
  } catch (e) {
    console.warn('[settingsStore] saveSettings failed:', e)
  }
}

export type ModuleSwitches = Pick<PersistedModuleSettings, 'enableOpenSpec' | 'enableGasCity' | 'enableGitCodeViews'>

/** Keeps a copy of the module switches where programs without a window find it, such as beadspec-mcp. */
export async function saveModuleSwitches(switches: ModuleSwitches): Promise<void> {
  try {
    const store = await getSettingsStore()
    const saved = await store.get<ModuleSwitches>(MODULES_KEY)
    if (JSON.stringify(saved ?? null) === JSON.stringify(switches)) return
    await store.set(MODULES_KEY, switches)
    await store.save()
  } catch (e) {
    console.warn('[settingsStore] saveModuleSwitches failed:', e)
  }
}
