// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createNote, createToolNote, type Note } from '../lib/notifications/note'
import { MAX_NOTES, MAX_PROJECTS, NOTIFICATION_STORAGE_KEY, createNotificationStore, unreadCount } from './notificationStore'
import type { StorageLike } from '../lib/storage'

const HARBOR = '/projects/harbor'
const memory = (initial?: string): StorageLike & { text: () => string | null } => {
  let value: string | null = initial ?? null
  return { getItem: () => value, setItem: (_, next) => { value = next }, text: () => value }
}
const note = (id: string, count = 1): Note => createNote({
  id, at: 1_000, away: false, donePlans: [],
  items: Array.from({ length: count }, (_, i) => ({ kind: 'issue', id: `${id}-${i}`, title: 'x'.repeat(200), how: 'finished', plan: null })),
})

describe('notification history', () => {
  it('keeps the newest first, per project, and across a restart', () => {
    const storage = memory()
    const store = createNotificationStore(storage)
    store.getState().put(HARBOR, note('a'))
    store.getState().put(HARBOR, note('b'))
    store.getState().put('/projects/tidepool', note('c'))
    const again = createNotificationStore(storage).getState().notes
    expect(again[HARBOR].map(entry => entry.id)).toEqual(['b', 'a'])
    expect(again['/projects/tidepool'].map(entry => entry.id)).toEqual(['c'])
  })

  it('keeps a message about new tool versions across a restart', () => {
    const storage = memory()
    const message = createToolNote([{ id: 'codex', name: 'Codex', version: '0.180.0' }], 'This computer (Linux)', 5)
    createNotificationStore(storage).getState().put(HARBOR, message)
    expect(createNotificationStore(storage).getState().notes[HARBOR]).toEqual([message])
  })

  it('replaces a message that grew instead of listing it twice', () => {
    const store = createNotificationStore(memory())
    store.getState().put(HARBOR, note('a'))
    store.getState().put(HARBOR, note('a', 3))
    expect(store.getState().notes[HARBOR]).toHaveLength(1)
    expect(store.getState().notes[HARBOR][0]).toMatchObject({ issues: 3 })
  })

  it('counts unread messages, and marks one or all as read', () => {
    const store = createNotificationStore(memory())
    for (const id of ['a', 'b', 'c']) store.getState().put(HARBOR, note(id))
    store.getState().markRead(HARBOR, 'b')
    expect(unreadCount(store.getState().notes[HARBOR])).toBe(2)
    store.getState().markRead(HARBOR)
    expect(unreadCount(store.getState().notes[HARBOR])).toBe(0)
    expect(unreadCount(undefined)).toBe(0)
  })

  it('clears one project only', () => {
    const storage = memory()
    const store = createNotificationStore(storage)
    store.getState().put(HARBOR, note('a'))
    store.getState().put('/projects/tidepool', note('b'))
    store.getState().clear(HARBOR)
    expect(createNotificationStore(storage).getState().notes).toEqual({ '/projects/tidepool': [expect.objectContaining({ id: 'b' })] })
  })

  it('stays small: a limited number of messages and projects', () => {
    const storage = memory()
    const store = createNotificationStore(storage)
    for (let p = 0; p < MAX_PROJECTS + 3; p++) {
      for (let i = 0; i < MAX_NOTES + 5; i++) store.getState().put(`/projects/p${p}`, note(`${p}-${i}`, 500))
    }
    const { notes } = store.getState()
    expect(Object.keys(notes)).toHaveLength(MAX_PROJECTS)
    expect(notes['/projects/p0']).toBeUndefined()
    expect(notes[`/projects/p${MAX_PROJECTS + 2}`].length).toBeLessThanOrEqual(MAX_NOTES)
    // Browsers allow about 5 MB for everything the app stores.
    expect(storage.text()!.length).toBeLessThan(1_000_000)
  })

  it('starts empty when the stored text is damaged, and drops entries it cannot show', () => {
    expect(createNotificationStore(memory('{oops')).getState().notes).toEqual({})
    expect(createNotificationStore(memory('[1]')).getState().notes).toEqual({})
    const mixed = JSON.stringify({ [HARBOR]: [{ id: 'bad' }, null, note('good')], '/projects/x': 'nonsense' })
    expect(createNotificationStore(memory(mixed)).getState().notes).toEqual({ [HARBOR]: [expect.objectContaining({ id: 'good' })] })
  })

  it('keeps working in memory when nothing can be stored', () => {
    const full: StorageLike = { getItem: () => null, setItem: () => { throw new Error('quota') } }
    const store = createNotificationStore(full)
    store.getState().put(HARBOR, note('a'))
    expect(store.getState().notes[HARBOR]).toHaveLength(1)
    expect(NOTIFICATION_STORAGE_KEY).toMatch(/^beadspec:/)
  })
})
