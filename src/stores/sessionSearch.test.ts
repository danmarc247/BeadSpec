import { describe, expect, it } from 'vitest'
import { SESSION_SEARCH_KEY } from '../lib/sessions/cass'
import { createSessionSearchStore } from './sessionSearch'

function storage(saved?: string) {
  const items = new Map(saved === undefined ? [] : [[SESSION_SEARCH_KEY, saved]])
  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value) }, items }
}
const store = (saved?: string) => {
  const place = storage(saved)
  return { ...place, state: createSessionSearchStore(() => place) }
}

describe('the switch for past sessions', () => {
  it('is off at first and when the saved settings cannot be read', () => {
    for (const saved of [undefined, 'no json', '[]', '{"enabled":"yes"}']) {
      expect(store(saved).state.getState(), String(saved)).toMatchObject({ enabled: false, licenceSeen: false, wizard: false })
    }
  })

  it('cannot be on without the licence', () => {
    expect(store('{"enabled":true}').state.getState().enabled).toBe(false)
    const { state, items } = store()
    state.getState().turnOn()
    expect(state.getState()).toMatchObject({ enabled: false, wizard: true })
    expect(items.size).toBe(0)
  })

  it('stays as it was chosen, and asks for the licence once', () => {
    const { state, items } = store()
    state.getState().acceptLicence()
    expect(store(items.get(SESSION_SEARCH_KEY)).state.getState().enabled).toBe(true)
    state.getState().turnOff()
    const later = store(items.get(SESSION_SEARCH_KEY)).state
    expect(later.getState().enabled).toBe(false)
    later.getState().turnOn()
    expect(later.getState()).toMatchObject({ enabled: true, wizard: false })
  })
})
