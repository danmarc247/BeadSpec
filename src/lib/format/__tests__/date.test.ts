import { describe, expect, it } from 'vitest'
import { formatAbsolute, formatDayOrTime, formatRelative, formatUntil } from '../date'

describe('date formatting helpers', () => {
  it('formats relative timestamps with a suffix', () => {
    const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000

    expect(formatRelative(twoHoursAgo)).toMatch(/2 hours ago/)
  })

  it('says until when with the time only where it matters', () => {
    const now = new Date(2026, 10, 5, 14, 0)
    const at = (...parts: [number, number, number, number, number]) => formatUntil(new Date(...parts).toISOString(), now)
    expect(formatUntil('2026-11-06', now)).toBe('Nov 6, 2026')
    expect(at(2026, 10, 6, 0, 0)).toBe('Nov 6, 2026')
    expect(at(2026, 10, 5, 18, 5)).toBe('6:05 PM')
    expect(at(2026, 10, 6, 1, 30)).toBe('Nov 6, 2026 1:30 AM')
    expect(formatUntil('soon', now)).toBe('soon')
  })

  it('formats absolute dates without time by default', () => {
    expect(formatAbsolute(new Date(2025, 0, 15, 9, 30, 0))).toBe('Jan 15, 2025')
  })

  it('formats absolute dates with time when requested', () => {
    expect(formatAbsolute(new Date(2025, 0, 15, 9, 30, 0), { includeTime: true })).toBe(
      'Jan 15, 2025 9:30 AM',
    )
  })

  it('accepts ISO string input', () => {
    expect(formatAbsolute('2025-01-15T12:00:00.000Z')).not.toHaveLength(0)
    expect(formatRelative(new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString())).toMatch(/ago/)
  })

  it('shows the time for today and the date for other days', () => {
    const today = new Date()
    today.setHours(9, 5, 0, 0)
    expect(formatDayOrTime(today)).toBe('9:05 AM')
    expect(formatDayOrTime(new Date(2025, 0, 15, 9, 5))).toBe('Jan 15, 2025')
    expect(formatDayOrTime('no date')).toBe('')
  })

  it('accepts numeric timestamp input', () => {
    expect(formatAbsolute(new Date(2025, 0, 15).getTime())).toBe('Jan 15, 2025')
  })
})
