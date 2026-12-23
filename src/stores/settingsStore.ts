import { emit } from '@tauri-apps/api/event'
import { load } from '@tauri-apps/plugin-store'
import { readEnvironmentIds } from '../lib/agentEnvironments/open'
import type { EnvironmentId } from '../lib/agentEnvironments/types'
import type { PersistedModuleSettings } from './moduleSettings'

const STORE_FILE = 'settings.json'
const STORE_KEY = 'settings'
const MODULES_KEY = 'modules'

export interface NotificationPrefs {
  assignment: boolean
  unblock: boolean
  comment: boolean
  globalMute: boolean
}

export interface BinaryPaths {
  bd: string
  openspec: string
  ruflo: string
  dolt: string
  gitnexus: string
}

export interface FeatureFlags {
  openspec: boolean
  ruflo: boolean
}

export interface TooltipPrefs {
  enabled: boolean
  delayMs: number
}

export type ThemeMode = 'system' | 'dark' | 'light'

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
  /** The agent environments that "Open in" offers. BeadSpec does not look for the others. */
  agentEnvironments: EnvironmentId[]
}

export const DEFAULT_SETTINGS: AppSettings = {
  features: { openspec: true, ruflo: true },
  binaryPaths: { bd: '', openspec: '', ruflo: '', dolt: '', gitnexus: '' },
  actor: 'me',
  quickCaptureShortcut: 'CmdOrCtrl+Shift+N',
  theme: 'system',
  density: 'default',
  zoom: 1.0,
  notificationPrefs: { assignment: true, unblock: true, comment: true, globalMute: false },
  tooltips: { enabled: true, delayMs: 500 },
  followMcp: false,
  agentEnvironments: [],
}

async function getStore() {
  return load(STORE_FILE, { defaults: {}, autoSave: false })
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const store = await getStore()
    const raw = await store.get<Partial<AppSettings>>(STORE_KEY)
    if (!raw) return DEFAULT_SETTINGS
    return {
      ...DEFAULT_SETTINGS,
      ...raw,
      features: { ...DEFAULT_SETTINGS.features, ...raw.features },
      binaryPaths: { ...DEFAULT_SETTINGS.binaryPaths, ...raw.binaryPaths },
      notificationPrefs: { ...DEFAULT_SETTINGS.notificationPrefs, ...raw.notificationPrefs },
      tooltips: { ...DEFAULT_SETTINGS.tooltips, ...raw.tooltips },
      agentEnvironments: readEnvironmentIds(raw.agentEnvironments),
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  try {
    const store = await getStore()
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
    const store = await getStore()
    const saved = await store.get<ModuleSwitches>(MODULES_KEY)
    if (JSON.stringify(saved ?? null) === JSON.stringify(switches)) return
    await store.set(MODULES_KEY, switches)
    await store.save()
  } catch (e) {
    console.warn('[settingsStore] saveModuleSwitches failed:', e)
  }
}
