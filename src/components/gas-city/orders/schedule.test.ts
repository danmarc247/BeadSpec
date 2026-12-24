import { describe, expect, it } from 'vitest'
import { nextRun, runsUntil } from './schedule'

const NOW = new Date(2026, 10, 5, 14, 20).getTime() // A Thursday.
const HOUR = 3_600_000
const order = (trigger: string, when: string | null, more = {}) => ({ trigger, when, enabled: true, last_run: null, due: false, ...more })
const next = (cron: string) => {
  const at = nextRun(order('cron', cron), NOW)
  if (at === null) return null
  const date = new Date(at)
  return [date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()]
}

describe('the next run of a cron order', () => {
  it.each([
    ['0 2 * * *', [11, 6, 2, 0]],
    ['30 14 * * *', [11, 5, 14, 30]],
    ['20 14 * * *', [11, 6, 14, 20]],
    ['*/15 * * * *', [11, 5, 14, 30]],
    ['0 9 * * 1', [11, 9, 9, 0]],
    ['0 9 * * mon-fri', [11, 6, 9, 0]],
    ['0 9 * * 7', [11, 8, 9, 0]],
    ['0 8,20 * * *', [11, 5, 20, 0]],
    ['0 0 1 jan *', [1, 1, 0, 0]],
    // Day of the month or weekday, whichever comes first.
    ['0 9 20 * 1', [11, 9, 9, 0]],
    ['0 0 29 2 *', [2, 29, 0, 0]],
  ])('%s', (cron, expected) => expect(next(cron)).toEqual(expected))

  it.each(['', '@daily', '0 2 * *', '99 2 * * *', '0 2 * * x', '*/0 * * * *', '5-1 * * * *'])('is not guessed for "%s"', cron => {
    expect(next(cron)).toBeNull()
  })

  it('is none for a day that never comes', () => expect(next('0 0 31 2 *')).toBeNull())
})

describe('the next run of an order with an interval', () => {
  const lastRun = new Date(NOW - 4 * HOUR).toISOString()

  it('counts from the last one', () => {
    expect(nextRun(order('cooldown', '6h', { last_run: lastRun }), NOW)).toBe(NOW + 2 * HOUR)
    expect(nextRun(order('cooldown', '1h30m', { last_run: lastRun }), NOW)).toBe(NOW)
    expect(nextRun(order('cooldown', '6h', { last_run: lastRun, due: true }), NOW)).toBe(NOW)
  })

  it('is not known before the first one', () => {
    expect(nextRun(order('cooldown', '6h', { due: null }), NOW)).toBeNull()
    expect(nextRun(order('cooldown', 'soon', { last_run: lastRun }), NOW)).toBeNull()
  })
})

it('has no next run when it is off or not on a clock', () => {
  expect(nextRun(order('cron', '0 2 * * *', { enabled: false }), NOW)).toBeNull()
  expect(nextRun(order('event', 'bead.created'), NOW)).toBeNull()
  expect(nextRun(order('manual', null), NOW)).toBeNull()
})

it('lists the runs of a day, up to a limit', () => {
  expect(runsUntil(order('cron', '0 */6 * * *'), NOW, NOW + 24 * HOUR, 50)).toHaveLength(4)
  expect(runsUntil(order('cron', '* * * * *'), NOW, NOW + 24 * HOUR, 50)).toHaveLength(50)
})
