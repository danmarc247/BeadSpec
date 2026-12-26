import { ENVIRONMENT_IDS } from '../lib/agentEnvironments/types'
import { REMOTE_PROJECT, demoProjectPath } from './data'
import type { RawHandlers } from './ipc'
import type { DemoOptions } from './options'

type StoreFiles = Record<string, Record<string, unknown>>

export interface DemoSettingsRef {
  current: Record<string, unknown>
}

/** Tauri plugin calls the app makes besides its own commands. Event calls are covered by mockIPC. */
export function createPluginHandlers(options: DemoOptions, settingsRef?: DemoSettingsRef): RawHandlers {
  const { sample, project, theme, density, advanced, actor, scenario, environments, rufloPart, editor } = options
  const initialProject = scenario === 'no-project'
    ? null
    : project === 'remote'
      ? REMOTE_PROJECT.project_path
      : demoProjectPath(sample)
  const initialSettings: Record<string, unknown> = {
    theme,
    density,
    advancedMode: advanced === 'on',
    actor,
    features: { openspec: true, ruflo: rufloPart === 'on' },
    agentEnvironments: environments === 'on' ? ENVIRONMENT_IDS : [],
    editor: editor === 'chosen' || editor === 'remote' ? { kind: 'found', id: 'zed' } : null,
  }
  if (settingsRef) settingsRef.current = initialSettings
  const files: StoreFiles = {
    'app.json': scenario === 'first-run' ? {}
      // No project now, but the app was used before.
      : { 'last-active-project': initialProject },
    'settings.json': { settings: initialSettings },
  }
  /** A resource id is the position of the file in this list, plus one. */
  const open: string[] = []
  const store = (args: Record<string, unknown>) => files[open[Number(args.rid) - 1]]
  const sessionKey = (file: string) => (file === 'layout.json' && typeof window !== 'undefined' ? `beadspec-demo:${window.location.search}:${file}` : null)
  const loadSession = (file: string) => {
    const key = sessionKey(file)
    if (!key) return
    try {
      const saved = window.sessionStorage.getItem(key)
      if (saved) files[file] = JSON.parse(saved) as Record<string, unknown>
    } catch { /* ignore storage errors in restricted contexts */ }
  }
  const saveSession = (file: string) => {
    const key = sessionKey(file)
    if (!key) return
    try {
      window.sessionStorage.setItem(key, JSON.stringify(files[file] ?? {}))
    } catch { /* ignore storage errors in restricted contexts */ }
  }

  return {
    'plugin:store|load': ({ path }) => {
      const file = String(path)
      if (!(file in files)) {
        files[file] = {}
        loadSession(file)
      }
      return open.push(file)
    },
    'plugin:store|get': args => {
      const values = store(args)
      const key = String(args.key)
      return [values[key] ?? null, key in values]
    },
    'plugin:store|set': args => {
      const file = open[Number(args.rid) - 1]
      const key = String(args.key)
      store(args)[key] = args.value
      if (settingsRef && file === 'settings.json' && key === 'settings' && typeof args.value === 'object' && args.value !== null) {
        settingsRef.current = args.value as Record<string, unknown>
      }
    },
    'plugin:store|delete': args => delete store(args)[String(args.key)],
    'plugin:store|save': args => {
      const file = open[Number(args.rid) - 1]
      if (file) saveSession(file)
      return null
    },

    'plugin:path|resolve_directory': () => '/home/dev',
    'plugin:opener|open_url': ({ url }) => { window.open(String(url), '_blank', 'noopener') },
    'plugin:opener|open_path': () => null,
    'plugin:opener|reveal_item_in_dir': () => null,
    'plugin:window|hide': () => null,
    'plugin:window|destroy': () => null,
    // The browser has its own zoom.
    'plugin:webview|set_webview_zoom': () => null,
  }
}
