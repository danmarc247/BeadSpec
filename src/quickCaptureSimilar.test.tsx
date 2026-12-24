// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import QuickCaptureApp from './QuickCaptureApp'
import { setQuickCaptureTitle } from './stores/quickCaptureTitle'
import { click, find, settle, text, type } from './test/app'

let root: Root
let calls: Array<{ command: string; args: Record<string, unknown> }>
const SIMILAR = [
  { id: 'harbor-1', title: 'Berth map shows tides', status: 'open' },
  { id: 'harbor-2', title: 'Tide times on the map', status: 'closed' },
  { id: 'harbor-3', title: 'Map of berths', status: 'open' },
  { id: 'harbor-4', title: 'Tide map', status: 'open' },
]

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  calls = []
  const replies: Record<string, (args: Record<string, unknown>) => unknown> = {
    'plugin:store|load': () => 1,
    'plugin:store|get': ({ key }) => (key === 'last-active-project' ? ['/projects/harbor', true] : [null, false]),
    get_workspace_context: () => null,
    detect_project_capabilities: () => ({ has_beads: true }),
    find_similar_issues: () => SIMILAR,
    show_main_window: () => null,
  }
  mockWindows('quick-capture', 'main')
  mockIPC((command, payload) => {
    const args = (payload ?? {}) as Record<string, unknown>
    calls.push({ command, args })
    return replies[command]?.(args) ?? null
  })
  // The mock of events leaves out emitTo, so the events are answered above.
  vi.stubGlobal('__TAURI_EVENT_PLUGIN_INTERNALS__', { unregisterListener() {} })
  document.body.innerHTML = '<div id="root"></div>'
  await act(async () => {
    root = createRoot(document.getElementById('root')!)
    root.render(<QuickCaptureApp />)
  })
  await settle(10)
})

afterEach(async () => {
  await act(async () => { root.unmount() })
  setQuickCaptureTitle('')
  clearMocks()
  vi.unstubAllGlobals()
})

const names = () => calls.map(({ command }) => command)

it('shows issues that may be the same, without creating anything', async () => {
  await type(find('input', 'Title') as HTMLInputElement, 'Show tide times on the berth map')
  await settle(50)
  expect(calls.filter(({ command }) => command === 'find_similar_issues').map(({ args }) => args)).toEqual([
    { projectPath: '/projects/harbor', title: 'Show tide times on the berth map' },
  ])
  expect(text()).toContain('Maybe this exists already')
  // The window has room for three.
  expect(text()).toContain('Map of berths')
  expect(text()).not.toContain('Tide map')
  expect(names()).not.toContain('create_issue')
})

it('opens one of them in the main window and keeps the text', async () => {
  await type(find('input', 'Title') as HTMLInputElement, 'Show tide times on the berth map')
  await settle(50)
  await click(find('button', 'Tide times on the map, Closed'))
  expect(names()).toContain('show_main_window')
  expect(calls.filter(({ command }) => command === 'plugin:event|emit_to').map(({ args }) => args.payload))
    .toContainEqual({ id: 'harbor-2', project: '/projects/harbor' })
  expect(names()).toContain('plugin:window|hide')
  expect((find('input', 'Title') as HTMLInputElement).value).toBe('Show tide times on the berth map')
})

it('asks nothing for a text that is too short to compare', async () => {
  await type(find('input', 'Title') as HTMLInputElement, 'ab')
  await settle(50)
  expect(names()).not.toContain('find_similar_issues')
})
