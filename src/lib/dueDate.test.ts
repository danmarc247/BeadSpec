import { describe, expect, it } from 'vitest'
import { dueDistance, dueEnd, dueGroup, dueLong, dueNote, isDay, isOverdue } from './dueDate'

const NOW = new Date(2027, 0, 4, 14, 30)
/** A day as Beads returns it: its first moment on this computer, in UTC. */
const stored = (year: number, month: number, day: number, hour = 0) => new Date(year, month - 1, day, hour).toISOString()

describe('due dates', () => {
  it('counts a day until its end and a time until that time', () => {
    const open = { status: 'open' }
    expect(isOverdue({ ...open, due_at: stored(2027, 1, 4) }, NOW)).toBe(false)
    expect(isOverdue({ ...open, due_at: '2027-01-04' }, NOW)).toBe(false)
    expect(isOverdue({ ...open, due_at: stored(2027, 1, 3) }, NOW)).toBe(true)
    expect(isOverdue({ ...open, due_at: stored(2027, 1, 4, 14) }, NOW)).toBe(true)
    expect(isOverdue({ ...open, due_at: stored(2027, 1, 4, 15) }, NOW)).toBe(false)
    expect(dueEnd('2027-01-04')).toBe(new Date(2027, 0, 5).getTime())
  })

  it('never calls closed work, work without a date or a damaged date overdue', () => {
    expect(isOverdue({ status: 'closed', due_at: stored(2020, 1, 1) }, NOW)).toBe(false)
    expect(isOverdue({ status: 'open', due_at: null }, NOW)).toBe(false)
    expect(isOverdue({ status: 'open', due_at: 'soon' }, NOW)).toBe(false)
  })

  it('names the distance', () => {
    const cases: Array<[string, string]> = [
      [stored(2027, 1, 4), 'today'],
      [stored(2027, 1, 5), 'tomorrow'],
      [stored(2027, 1, 9), 'in 5 days'],
      [stored(2027, 1, 3), '1 day overdue'],
      [stored(2026, 12, 24), '11 days overdue'],
      [stored(2027, 1, 4, 9), 'overdue since today'],
    ]
    expect(cases.map(([value]) => dueDistance(value, NOW))).toEqual(cases.map(([, words]) => words))
    expect([stored(2027, 1, 4), stored(2027, 1, 5), stored(2027, 1, 9), stored(2028, 1, 9), stored(2027, 1, 2), 'soon'].map(value => dueNote(value, NOW)))
      .toEqual(['Due today', 'Due tomorrow', 'Due Jan 9', 'Due Jan 9, 2028', '2 days overdue', ''])
    expect(dueLong('2027-01-09', NOW)).toBe('Jan 9, 2027, in 5 days')
  })

  it('sorts open work into groups by the calendar', () => {
    const group = (due_at: string | null, status = 'open') => dueGroup({ status, due_at }, NOW)
    expect([stored(2027, 1, 3), stored(2027, 1, 4), stored(2027, 1, 11, 23), stored(2027, 1, 12), null].map(at => group(at)))
      .toEqual(['overdue', 'soon', 'soon', 'later', 'none'])
    expect(group(stored(2027, 1, 3), 'closed')).toBeNull()
  })

  it('accepts only days that exist', () => {
    expect(['2027-01-31', '2027-02-31', '31.1.2027', ''].map(isDay)).toEqual([true, false, false, false])
  })
})
