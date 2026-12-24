import { describe, expect, it } from 'vitest'
import { formatEstimate, parseEstimate, parseField, patchOf, storedValue, typedValue, webAddress } from './issueFields'

describe('estimates', () => {
  it('reads what people type', () => {
    const cases: Array<[string, number | null]> = [
      ['90', 90], ['90m', 90], ['1.5h', 90], ['1,5 h', 90], ['1h 30m', 90], ['1h30m', 90], ['1:30', 90], ['2 hours', 120], ['45 min', 45],
      ['soon', null], ['-5', null], ['1d', null], ['h', null],
    ]
    expect(cases.map(([text]) => parseEstimate(text))).toEqual(cases.map(([, minutes]) => minutes))
  })

  it('writes them so that they are read as the same', () => {
    expect([15, 60, 90, 2400].map(formatEstimate)).toEqual(['15m', '1h', '1h 30m', '40h'])
    for (const minutes of [1, 59, 60, 61, 2405]) expect(parseEstimate(formatEstimate(minutes))).toBe(minutes)
  })
})

describe('fields', () => {
  it('reads and patches the same place', () => {
    for (const [field, value] of [['due', '2027-01-04T00:00:00Z'], ['estimate', '90'], ['design', 'a'], ['external_ref', 'gh-9'], ['parent', 'B-1']] as const) {
      expect(storedValue(patchOf(field, value), field)).toBe(value)
      expect(storedValue(patchOf(field, null), field)).toBe('')
    }
    expect(typedValue('estimate', '90')).toBe('1h 30m')
  })

  it('stores texts unchanged, and refuses what a field cannot hold', () => {
    expect(parseField('notes', ' a\n')).toEqual({ value: ' a\n' })
    expect(parseField('notes', '')).toEqual({ value: null })
    expect(parseField('external_ref', ' gh-9 ')).toEqual({ value: 'gh-9' })
    expect(parseField('estimate', '0')).toEqual({ value: null })
    expect(parseField('estimate', 'soon')).toHaveProperty('error')
    expect(parseField('title', '  ')).toHaveProperty('error')
  })

  it('opens only web addresses', () => {
    expect(webAddress('https://example.com/a')).toBe('https://example.com/a')
    expect(['gh-9', 'javascript:alert(1)', 'file:///etc/passwd'].map(webAddress)).toEqual([null, null, null])
  })
})
