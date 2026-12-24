import { describe, expect, it } from 'vitest'
import type { NeedItem } from './items'
import { sinceText } from './words'

const NOW = Date.parse('2026-01-10T00:00:00Z')
const SINCE = '2026-01-09T23:54:00Z'
// Only the kind and the time matter here.
const of = (kind: NeedItem['kind'], since: string | null = SINCE) => sinceText({ kind, since }, NOW)

describe('sinceText', () => {
  it('says what happened at that time, for each kind of item', () => {
    expect(of('session')).toBe('Waiting for 6 minutes')
    expect(of('stuck')).toBe('Stuck for 6 minutes')
    expect(of('reply')).toBe('Written 6 minutes ago')
    expect(of('mail')).toBe('Written 6 minutes ago')
    expect(of('due')).toBe('Due 6 minutes ago')
    expect(of('overdue')).toBeNull()
    expect(of('failed')).toBe('Failed 6 minutes ago')
    expect(of('finished')).toBe('Finished 6 minutes ago')
    for (const kind of ['question', 'quiet', 'blocked', 'circle', 'plan'] as const) expect(of(kind), kind).toBe('Last change 6 minutes ago')
  })
  it('says nothing without a time', () => {
    expect(of('mentioned', null)).toBeNull()
    expect(of('session', 'soon')).toBeNull()
  })
})
