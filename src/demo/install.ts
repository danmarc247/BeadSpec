import { mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { prepareFinishedWork } from './finishedWork'
import { seedChatSettings } from './chat'
import { createHandlers } from './handlers'
import { createDispatcher, type RawHandlers } from './ipc'
import type { DemoOptions } from './options'
import { createPluginHandlers } from './plugins'
import { DemoProject } from './project'
import { seedSessionSearch } from './sessions'
import { seedTrackerSettings } from './trackers'

/** Test hooks, available in the page as `window.__DEMO__`. */
export interface DemoInspector {
  /** Every backend and plugin call, in order. */
  calls: Array<{ command: string; args: Record<string, unknown> }>
  /** Calls that have no handler. Also logged as console errors. */
  unmocked: string[]
  project: DemoProject
}

declare global {
  interface Window { __DEMO__?: DemoInspector }
}

/** Replace the Tauri runtime. Must run before any app module loads. `plugins` answers in place of the usual plugin calls. */
export function installDemo(options: DemoOptions, plugins: RawHandlers = {}) {
  const demo: DemoInspector = { calls: [], unmocked: [], project: new DemoProject(options) }
  window.__DEMO__ = demo
  prepareFinishedWork(options)
  seedTrackerSettings(options)
  seedChatSettings(options)
  seedSessionSearch(options)

  const settingsRef = { current: {} as Record<string, unknown> }
  const dispatch = createDispatcher(
    createHandlers(options, demo.project, () => settingsRef.current),
    { ...createPluginHandlers(options, settingsRef), ...plugins },
    command => {
      demo.unmocked.push(command)
      console.error(`[demo] unmocked command: ${command}. Add a handler in src/demo/.`)
    },
  )

  mockWindows(options.window, 'main', 'quick-capture')
  mockIPC(async (command, payload) => {
    const args = (payload ?? {}) as Record<string, unknown>
    demo.calls.push({ command, args })
    if (options.delay > 0 && !command.startsWith('plugin:')) {
      await new Promise(resolve => setTimeout(resolve, options.delay))
    }
    // Real IPC serialises results, so the app never shares objects with the backend.
    return structuredClone(await dispatch(command, args))
  }, { shouldMockEvents: true })
  return demo
}
