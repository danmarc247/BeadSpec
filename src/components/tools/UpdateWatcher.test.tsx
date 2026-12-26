// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsProvider } from '../../contexts/SettingsContext'
import { buildDemoAppRelease, buildDemoToolsReport } from '../../demo/tools'
import { useProjectStore } from '../../hooks/useProject'
import { useNotificationStore } from '../../stores/notificationStore'
import { DEFAULT_SETTINGS, type AppSettings } from '../../stores/settingsStore'
import { useToolUpdatesStore } from '../../stores/toolUpdatesStore'
import { cleanUp, mockBackend, render } from '../../test/render'
import { NotificationBell } from '../notifications/NotificationBell'
import { ToastContainer } from '../ui/Toast'
import { useToastStore } from '../../stores/toasts'
import { useSettingsWindow } from '../../stores/settingsWindow'
import { FIRST_LOOK_MS, LOOK_EVERY_MS, UpdateWatcher } from './UpdateWatcher'

const HARBOR = '/projects/harbor'
let calls: Array<[command: string, target: unknown, check: unknown]> = []
let isOffline = false
let gitnexusState: 'fresh' | 'outdated' = 'fresh'

async function start(settings: Partial<AppSettings> = {}) {
  mockBackend({
    stored: { settings: { ...DEFAULT_SETTINGS, autoCheckTools: true, ...settings } },
    handlers: {
      inspect_tools: ({ targetPath, check }) => {
        calls.push(['inspect_tools', targetPath, check])
        return { ...buildDemoToolsReport(String(targetPath), isOffline ? 'known' : 'daily', gitnexusState), latest_checked_at: isOffline ? null : Date.now() }
      },
      check_app_release: ({ check }) => {
        calls.push(['check_app_release', null, check])
        if (isOffline) throw 'offline'
        return buildDemoAppRelease('daily')
      },
    },
  })
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsProvider><UpdateWatcher /><NotificationBell /><ToastContainer /></SettingsProvider>
    </QueryClientProvider>,
  )
  await pass(100)
}

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const notes = () => useNotificationStore.getState().notes[HARBOR] ?? []
const bell = () => document.querySelector<HTMLElement>('[aria-label^="Notifications"]')!

describe('the automatic check', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z') })
    calls = []
    isOffline = false
    gitnexusState = 'fresh'
    useNotificationStore.setState({ notes: {} })
    useToolUpdatesStore.setState({ places: {}, outdated: {}, checkedAt: {}, app: null, announced: [], announcedFarBehind: [] })
    useToastStore.setState({ toasts: [] })
    useSettingsWindow.setState({ page: null, setting: null })
    useProjectStore.setState({ activeProject: HARBOR })
  })
  afterEach(async () => {
    await cleanUp()
    vi.useRealTimers()
  })

  it('does nothing until it is switched on', async () => {
    await start({ autoCheckTools: false })
    await pass(3 * LOOK_EVERY_MS)
    expect(calls).toEqual([])
  })

  it('looks once a day at the computer of the open project and names each version once', async () => {
    await start()
    await pass(FIRST_LOOK_MS)
    expect(calls).toEqual([['inspect_tools', HARBOR, 'daily'], ['check_app_release', null, 'daily']])
    expect(notes()).toHaveLength(1)
    expect(bell().getAttribute('aria-label')).toContain('1 new')
    // No message pops up.
    expect(document.querySelector('[data-toast]')).toBeNull()

    await pass(23 * LOOK_EVERY_MS)
    expect(calls).toHaveLength(2)
    await pass(2 * LOOK_EVERY_MS)
    expect(calls).toHaveLength(4)
    expect(notes()).toHaveLength(1)
  })

  it('opens the page from the list under the bell', async () => {
    await start()
    await pass(FIRST_LOOK_MS)
    await act(async () => bell().click())
    const row = [...document.querySelectorAll('button')].find(button => button.textContent?.includes('new versions are available'))!
    expect(row.textContent).toContain('BeadSpec+ 0.6.1, OpenSpec 2.4.2, GitHub CLI 2.108.0 and')
    await act(async () => row.click())
    expect(useSettingsWindow.getState().page).toBe('Tools & Updates')
  })

  it('stays silent without a connection and tries again within the day', async () => {
    isOffline = true
    await start()
    await pass(FIRST_LOOK_MS)
    expect([notes(), calls.length]).toEqual([[], 2])
    isOffline = false
    await pass(LOOK_EVERY_MS)
    expect(calls).toHaveLength(4)
    expect(notes()).toHaveLength(1)
  })

  it('counts without a message when notifications are off', async () => {
    await start({ notificationPrefs: { ...DEFAULT_SETTINGS.notificationPrefs, enabled: false } })
    await pass(FIRST_LOOK_MS)
    expect(notes()).toEqual([])
    expect(useToolUpdatesStore.getState().places[HARBOR].length).toBeGreaterThan(1)
  })

  it('shows a non-intrusive toast once when a tool is far behind or unsupported', async () => {
    gitnexusState = 'outdated'
    await start()
    await pass(FIRST_LOOK_MS)
    const toast = document.querySelector<HTMLElement>('[data-toast]')
    expect(toast).not.toBeNull()
    expect(toast?.textContent).toContain('GitNexus 1.6.2 is too old for BeadSpec+')
    const open = [...toast!.querySelectorAll('button')].find(btn => btn.textContent === 'Tools & Updates')!
    await act(async () => open.click())
    expect(useSettingsWindow.getState().page).toBe('Tools & Updates')

    // Not repeated on the next day for the same version.
    useSettingsWindow.setState({ page: null, setting: null })
    await pass(25 * LOOK_EVERY_MS)
    expect(document.querySelector('[data-toast]')).toBeNull()
  })
})
