import { describe, expect, it } from 'vitest'
import { decodeHash, encodeHash } from './hashState'

describe('hash state', () => {
  it('round-trips the view state and keeps the open issue apart from it', () => {
    const state = { view: 'ready' as const, filters: { status: ['open'], search: 'a&b=#1' } }
    expect(decodeHash('#' + encodeHash(state, 'harbor-0ws'))).toEqual({ state, taskId: 'harbor-0ws' })
    expect(decodeHash(encodeHash(state))).toEqual({ state, taskId: null })
  })

  it('round-trips GitNexus symbol and Gas City navigation fields', () => {
    const codeState = { view: 'processes' as const, processId: 'flow-1', symbolId: 'fn:createReservation' }
    expect(decodeHash('#' + encodeHash(codeState))).toEqual({ state: codeState, taskId: null })

    const cityState = { view: 'gascity' as const, gasCity: '/home/dev/city', gasCityTab: 'agents' }
    expect(decodeHash('#' + encodeHash(cityState, 'harbor-9k2'))).toEqual({ state: cityState, taskId: 'harbor-9k2' })
  })

  it.each(['', '#', '#taskId=x', '#%7Bbroken', '#null', '#%5B1%5D', '#%E0%A4%A'])('ignores %j', hash => {
    expect(decodeHash(hash)).toEqual({ state: {}, taskId: null })
  })
})
