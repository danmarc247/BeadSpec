import { describe, expect, it } from 'vitest'
import { buildDemoAppRelease, buildDemoToolsReport } from '../demo/tools'
import type { StorageLike } from '../lib/storage'
import { DAY_MS, TOOL_UPDATES_STORAGE_KEY, createToolUpdatesStore } from './toolUpdatesStore'

const memory = (initial?: string): StorageLike => {
  let value: string | null = initial ?? null
  return { getItem: () => value, setItem: (_, next) => { value = next } }
}
const report = (at: number | null) => ({ ...buildDemoToolsReport(null, 'now'), latest_checked_at: at })
const CODEX = { id: 'codex', name: 'Codex', version: '0.180.0' }

describe('tool updates', () => {
  it('is due once a day for each project, also after a restart', () => {
    const storage = memory()
    const store = () => createToolUpdatesStore(storage).getState()
    expect(store().isDue('/work/app', 1_000)).toBe(true)
    store().recordTools('/work/app', report(1_000), 1_000)
    expect(store().isDue('/work/app', DAY_MS)).toBe(false)
    expect(store().isDue('ssh://box/srv/app', DAY_MS)).toBe(true)
    expect(store().isDue('/work/app', 1_000 + DAY_MS)).toBe(true)
    // The clock was set back.
    expect(store().isDue('/work/app', 10)).toBe(true)
  })

  it('tries again sooner when there was no connection', () => {
    const { recordTools, isDue } = createToolUpdatesStore(memory()).getState()
    recordTools(null, report(null), DAY_MS)
    expect(isDue(null, DAY_MS)).toBe(true)
    recordTools(null, report(1), 5 * DAY_MS)
    expect(isDue(null, 5 * DAY_MS)).toBe(true)
  })

  it('names a version once for each computer', () => {
    const storage = memory()
    const announce = (place: string, version = CODEX.version) => createToolUpdatesStore(storage).getState().announce(place, [{ ...CODEX, version }])
    expect(announce('This computer')).toHaveLength(1)
    expect(announce('This computer')).toHaveLength(0)
    expect(announce('SSH host: box')).toHaveLength(1)
    expect(announce('This computer', '0.181.0')).toHaveLength(1)
    const app = [{ id: 'beadspec', name: 'BeadSpec+', version: '0.5.0' }]
    const { announce: again } = createToolUpdatesStore(storage).getState()
    expect([again('This computer', app).length, again('SSH host: box', app).length]).toEqual([1, 0])
  })

  it('forgets a new version of BeadSpec+ after it was installed', () => {
    const store = createToolUpdatesStore(memory())
    store.getState().recordRelease(buildDemoAppRelease('now'))
    expect(store.getState().app?.version).toBe('0.5.0')
    store.getState().recordRelease({ ...buildDemoAppRelease('now'), update_available: false })
    expect(store.getState().app).toBeNull()
  })

  it('starts empty when the stored text is damaged', () => {
    for (const text of ['{', '[]', '{"places":{"local":[{"id":1}]},"checkedAt":{"local":"x"},"announced":7}']) {
      const storage = memory(text)
      expect(storage.getItem(TOOL_UPDATES_STORAGE_KEY)).toBe(text)
      const { places, checkedAt, announced } = createToolUpdatesStore(storage).getState()
      expect([Object.values(places).flat(), checkedAt, announced]).toEqual([[], {}, []])
    }
  })
})
