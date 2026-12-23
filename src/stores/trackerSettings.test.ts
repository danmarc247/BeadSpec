import { describe, expect, it } from 'vitest'
import type { StorageLike } from './moduleSettings'
import { connectionOf, createTrackerSettingsStore, DEFAULT_TRACKER_SETTINGS } from './trackerSettings'
import { TRACKER_SETTINGS_KEY } from '../lib/trackers/trackers'

const HARBOR = '/projects/harbor'
const LINEAR = { kind: 'linear' as const, address: 'https://api.linear.app', project: 'HAR', account: '' }

function setup(saved?: string) {
  const data = new Map(saved === undefined ? [] : [[TRACKER_SETTINGS_KEY, saved]])
  const storage: StorageLike = { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value) } }
  const open = () => createTrackerSettingsStore(() => storage)
  return { data, open, store: open() }
}

describe('tracker settings', () => {
  it('are off for every project until somebody turns them on', () => {
    const { store, open } = setup()
    expect(store.getState().projects).toEqual({})
    expect(connectionOf(DEFAULT_TRACKER_SETTINGS)).toBeNull()
    store.getState().connect(HARBOR, LINEAR)
    expect(connectionOf(open().getState().projects[HARBOR])).toEqual(LINEAR)
    expect(Object.keys(open().getState().projects)).toEqual([HARBOR])
  })

  it('keep the place while the switch is off or another tracker is chosen', () => {
    const { store } = setup()
    store.getState().connect(HARBOR, LINEAR)
    store.getState().update(HARBOR, { enabled: false })
    expect(connectionOf(store.getState().projects[HARBOR])).toBeNull()
    store.getState().update(HARBOR, { enabled: true, tracker: 'jira' })
    expect(connectionOf(store.getState().projects[HARBOR])).toBeNull()
    store.getState().update(HARBOR, { tracker: 'linear' })
    expect(connectionOf(store.getState().projects[HARBOR])).toEqual(LINEAR)
    store.getState().disconnect(HARBOR)
    expect(store.getState().projects[HARBOR]).toEqual({ enabled: true, tracker: 'none', places: {} })
  })

  it('never save anything but the known fields', () => {
    const { data, store } = setup()
    store.getState().connect(HARBOR, { ...LINEAR, token: 's3cret' } as typeof LINEAR)
    expect(data.get(TRACKER_SETTINGS_KEY)).not.toContain('s3cret')
  })

  it.each(['{broken', '[]', '{"/projects/harbor": 5}', '{"/projects/harbor": {"enabled": "yes", "tracker": "trello", "places": {"jira": {}}}}'])(
    'survive damaged data: %s', saved => {
      const settings = setup(saved).store.getState().projects[HARBOR] ?? DEFAULT_TRACKER_SETTINGS
      expect(settings).toEqual(DEFAULT_TRACKER_SETTINGS)
    },
  )
})
