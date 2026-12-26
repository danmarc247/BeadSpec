import { emit } from '@tauri-apps/api/event'
import type { ActivityEvent } from '../bindings'
import { activityChannel } from '../components/activity-feed/activityCache'
import { createNote, type Note } from '../lib/notifications/note'
import type { FinishedItem } from '../lib/notifications/tracker'
import { useLiveModeStore } from '../stores/liveModeStore'
import { useNotificationStore } from '../stores/notificationStore'
import { NOW, PROJECT_PATH } from './data'
import type { DemoOptions } from './options'
import type { DemoProject } from './project'

// Agents that finish work in Harbor while Live Mode is on, for the notifications.

const BERTHS = { slug: 'add-berth-reservations', title: 'Berth reservations v2' }
const FINISHED = {
  single: ['harbor-t1a'],
  bundle: ['harbor-9k2.2', 'harbor-9k2.3', 'harbor-9k2.4', 'harbor-9k2.5', 'harbor-9k2.6', 'harbor-9k2'],
} as const

const issue = (id: string, title: string, over: Partial<FinishedItem> = {}): FinishedItem =>
  ({ kind: 'issue', id, title, how: 'finished', plan: null, ...over })

function sampleHistory(): Note[] {
  const note = (minutesAgo: number, read: boolean, items: FinishedItem[], over: { away?: boolean; donePlans?: string[] } = {}): Note =>
    ({ ...createNote({ id: `demo-${minutesAgo}`, at: NOW - minutesAgo * 60_000, items, donePlans: [], away: false, ...over }), read })
  return [
    note(4, false, [issue('harbor-t1a', 'Show the berth number in the reservation email', { by: 'harbor/coder-1' })]),
    note(38, false, [
      issue('harbor-9k2.3', 'Expose reservation search endpoint', { plan: BERTHS, by: 'harbor/coder-2' }),
      issue('harbor-9k2.4', 'Reservation calendar view', { plan: BERTHS, by: 'harbor/coder-1' }),
      issue('harbor-9k2.6', 'Document the reservation API', { plan: BERTHS, by: 'harbor/coder-2' }),
    ], { away: true }),
    note(190, true, [{ kind: 'plan', id: 'vessel-history-pages', title: 'Vessel history pages', how: 'closed', plan: null, folder: '2026-10-02-vessel-history-pages' }]),
    note(1_500, true, [issue('harbor-p5y', 'Paginate the vessel history page', { by: 'jonas' })]),
  ]
}

/** Turns Live Mode on and fills the list under the bell. */
export function prepareFinishedWork({ finished }: Pick<DemoOptions, 'finished'>) {
  if (finished === 'none') return
  useLiveModeStore.getState().setEnabled(true)
  const { clear, put } = useNotificationStore.getState()
  clear(PROJECT_PATH)
  if (finished === 'history') sampleHistory().reverse().forEach(note => put(PROJECT_PATH, note))
}

/**
 * Returns what to run before the issues are listed, or asked for their revision. The first look
 * after the first list finds the finished work.
 */
export function createFinishedWork({ finished }: Pick<DemoOptions, 'finished'>, project: DemoProject) {
  let looks = 0
  return async (what: 'list' | 'revision') => {
    if (what === 'revision' && looks === 0) return
    if (++looks !== 2 || (finished !== 'single' && finished !== 'bundle')) return
    for (const id of FINISHED[finished]) {
      project.setField(id, 'status', 'closed')
      // Like a record of the Beads journal.
      const record = { seq: looks, op: 'close', issue_id: id, actor: 'harbor/coder-1' }
      await emit(activityChannel(PROJECT_PATH), {
        id: `bd:journal:${id}`, ts: new Date().toISOString(), kind: 'bd.close', source: 'bd',
        summary: `Issue ${id}: close`, detail: JSON.stringify(record), correlation_id: id,
      } satisfies ActivityEvent)
    }
  }
}
