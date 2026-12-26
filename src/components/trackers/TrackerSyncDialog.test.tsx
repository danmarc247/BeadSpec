// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { TrackerBead, TrackerSyncDirection, TrackerSyncPreview, TrackerSyncResult } from '../../bindings'
import { click, closeApp, find, HARBOR, PROJECT, renderApp, text, type AppOptions } from '../../test/app'

afterEach(closeApp)

const task = HARBOR.tasks.find(entry => entry.status !== 'closed')!
const PLACE = { address: 'https://api.linear.app', project: 'HAR', account: '' }
const bead: TrackerBead = {
  id: task.id,
  title: task.title,
  status: task.status,
  priority: task.priority,
  task_type: task.task_type,
  updated_at: task.updated_at,
  changes: [],
  external_ref: 'https://linear.app/harbor/issue/HAR-1',
  link: { kind: 'issue', key: 'HAR-1' },
}

function makePreview(direction: TrackerSyncDirection, overrides: Partial<TrackerSyncPreview> = {}): TrackerSyncPreview {
  const flag = direction === 'pull' ? ' --pull' : direction === 'push' ? ' --push' : ''
  return {
    direction,
    command_preview: `bd linear sync${flag} --dry-run`,
    to_create: ['+ HAR-12: New issue from Linear'],
    to_update: ['~ HAR-1: Status open -> in_progress'],
    conflicts: [],
    raw_output: `Dry run output for ${direction}\n+ HAR-12: New issue from Linear`,
    not_understood: [],
    state: 'changes',
    ...overrides,
  }
}

const alertText = () => document.querySelector('[role="alert"]')?.textContent

async function openTrackerView(options: AppOptions & { configured?: boolean } = {}) {
  const { configured = true, handlers, ...rest } = options
  const trackerSettings = {
    [PROJECT]: {
      enabled: true,
      tracker: 'linear',
      places: configured ? { linear: PLACE } : {},
    },
  }
  const app = await renderApp({
    hash: { view: 'tracker' },
    local: { 'beadspec:trackers': JSON.stringify(trackerSettings) },
    handlers: {
      inspect_tracker_connection: ({ connection }) => ({
        connection,
        host: 'api.linear.app',
        credential: 'session',
        token_variable: 'LINEAR_API_KEY',
      }),
      list_tracker_beads: () => [bead],
      preview_tracker_sync: ({ direction }) => makePreview(direction as TrackerSyncDirection),
      run_tracker_sync: ({ direction }): TrackerSyncResult => ({
        direction: direction as TrackerSyncDirection,
        command_preview: direction === 'pull' ? 'bd linear sync --pull' : direction === 'push' ? 'bd linear sync --push' : 'bd linear sync',
        succeeded: true,
        summary: 'Synced 2 issues with Linear.',
        raw_output: 'Synced 2 issues with Linear.\nDone.',
      }),
      ...handlers,
    },
    ...rest,
  })
  return app
}

describe('TrackerSyncDialog', () => {
  it('runs dry-run preview automatically, updates on direction change, and toggles raw output', async () => {
    const { calls } = await openTrackerView()

    await click(find('button', 'Sync…'))

    const previewCalls = () => calls.filter(call => call.command === 'preview_tracker_sync')
    const runCalls = () => calls.filter(call => call.command === 'run_tracker_sync')

    expect(previewCalls()).toEqual([
      { command: 'preview_tracker_sync', args: { projectPath: PROJECT, kind: 'linear', direction: 'pull' } },
    ])
    expect(runCalls()).toEqual([])
    expect(text()).toContain('bd linear sync --pull --dry-run')
    expect(text()).toContain('+ HAR-12: New issue from Linear')
    expect(text()).toContain('~ HAR-1: Status open -> in_progress')

    // Raw output starts hidden and toggles open on click.
    expect(document.querySelector('[data-testid="tracker-sync-raw-output"]')).toBeNull()
    await click(find('button', 'Show raw output'))
    expect(document.querySelector('[data-testid="tracker-sync-raw-output"]')?.textContent).toContain('Dry run output for pull')

    // Switching direction re-runs dry-run preview without running sync.
    await click(find('[role="radio"]', 'Push to Linear'))
    expect(previewCalls()).toHaveLength(2)
    expect(previewCalls()[1]?.args).toEqual({ projectPath: PROJECT, kind: 'linear', direction: 'push' })
    expect(text()).toContain('bd linear sync --push --dry-run')
    expect(runCalls()).toEqual([])
  })

  it('highlights conflicts with a warning alert and requires explicit confirmation', async () => {
    await openTrackerView({
      handlers: {
        preview_tracker_sync: ({ direction }) => makePreview(direction as TrackerSyncDirection, {
          conflicts: ['CONFLICT: HAR-9 modified both locally and in Linear'],
        }),
      },
    })

    await click(find('button', 'Sync…'))

    const alerts = [...document.querySelectorAll('[role="alert"]')]
    expect(alerts.some(el => el.textContent?.includes('1 conflict detected'))).toBe(true)
    expect(text()).toContain('CONFLICT: HAR-9 modified both locally and in Linear')
    expect(find('button', 'Sync anyway')).toBeTruthy()
  })

  it('says that both sides are in sync only when bd says so', async () => {
    const nothing = { to_create: [], to_update: [], raw_output: '' }
    let answer: Partial<TrackerSyncPreview> = { ...nothing, state: 'in_sync' }
    await openTrackerView({
      handlers: {
        preview_tracker_sync: ({ direction }) => makePreview(direction as TrackerSyncDirection, answer),
      },
    })
    await click(find('button', 'Sync…'))
    expect(text()).toContain('already in sync')

    answer = { ...nothing, state: 'unknown', not_understood: ['3 issues differ'] }
    await click(find('[role="radio"]', 'Push to Linear'))
    expect(text()).not.toContain('already in sync')
    expect(alertText()).toContain('It is unknown whether there are changes to sync')
    expect(alertText()).toContain('3 issues differ')

    answer = { not_understood: ['Link sync skipped'] }
    await click(find('[role="radio"]', 'Two-way sync'))
    expect(alertText()).toContain('There may be more changes')
    expect(text()).toContain('1 to create')
  })

  it('runs sync only after confirmation, invalidates queries, and shows result summary', async () => {
    const { calls } = await openTrackerView()

    await click(find('button', 'Sync…'))
    const tasksBefore = calls.filter(call => call.command === 'list_tasks').length
    const beadsBefore = calls.filter(call => call.command === 'list_tracker_beads').length

    expect(calls.filter(call => call.command === 'run_tracker_sync')).toEqual([])

    await click(find('button', 'Confirm & sync'))

    expect(calls.filter(call => call.command === 'run_tracker_sync')).toEqual([
      { command: 'run_tracker_sync', args: { projectPath: PROJECT, kind: 'linear', direction: 'pull' } },
    ])
    expect(text()).toContain('Sync complete')
    expect(text()).toContain('Synced 2 issues with Linear.')
    expect(calls.filter(call => call.command === 'list_tasks').length).toBeGreaterThan(tasksBefore)
    expect(calls.filter(call => call.command === 'list_tracker_beads').length).toBeGreaterThan(beadsBefore)
  })

  it('hides the Sync button in view-only mode and when tracker is not configured', async () => {
    await openTrackerView({
      settings: { projectPermissions: { [PROJECT]: 'view_only' } },
    })
    const buttons = [...document.querySelectorAll('button')].map(btn => btn.textContent?.trim())
    expect(buttons).not.toContain('Sync…')

    await closeApp()
    await openTrackerView({ configured: false })
    const unconfiguredButtons = [...document.querySelectorAll('button')].map(btn => btn.textContent?.trim())
    expect(unconfiguredButtons).not.toContain('Sync…')
  })
})
