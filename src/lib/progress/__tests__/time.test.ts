import { afterEach, describe, expect, it } from 'vitest'
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../../format/duration'
import {
  axisTicks, buildSlotStarts, clockHour, closedHeading, formatPoint, PERIOD_IDS, PERIODS, progressWindow, quietFor,
  readPeriod, slotsUntil, type ProgressPeriod,
} from '../time'

const HOME = process.env.TZ
const inZone = (zone: string) => { process.env.TZ = zone }
afterEach(() => {
  if (HOME === undefined) delete process.env.TZ
  else process.env.TZ = HOME
})
const at = (time: string) => Date.parse(time)
const labels = (period: ProgressPeriod, now: number) => axisTicks({ period, now }).map(tick => tick.label)

/** Summer time ends and begins, and zones whose hours do not start with those of UTC. */
const MOMENTS: Array<[string, string]> = [
  ['UTC', '2026-12-23T21:37:12.345Z'],
  ['Europe/Berlin', '2026-10-25T09:20:00Z'],
  ['Europe/Berlin', '2026-03-29T09:20:00Z'],
  ['America/New_York', '2026-11-01T14:03:00Z'],
  ['Asia/Kolkata', '2026-12-23T21:37:00Z'],
  ['Australia/Lord_Howe', '2026-04-05T02:10:00Z'],
]

it('keeps a stored period, and reads those of earlier versions', () => {
  expect([7, 30, 90, '6h', '30d'].map(readPeriod)).toEqual(['7d', '30d', '30d', '6h', '30d'])
  expect([undefined, null, 14, '90d', 'toString'].map(readPeriod)).toEqual(Array(5).fill('24h'))
})

describe.each(MOMENTS)('slots in %s at %s', (zone, time) => {
  it('contain every period, the one before it, clock hours and midnights', () => {
    inZone(zone)
    const now = at(time)
    const starts = buildSlotStarts(now)
    expect(starts[starts.length - 1]).toBe(now)
    expect(starts.every((start, i) => i === 0 || start > starts[i - 1])).toBe(true)
    expect(starts.length).toBeLessThan(1_000)
    const known = new Set(starts)
    for (const { ms, slotMs } of Object.values(PERIODS)) {
      for (let back = 0; back <= 2 * ms; back += slotMs) expect(known.has(now - back)).toBe(true)
    }
    // No slot of the last 30 days belongs to two clock hours, and none to two days.
    for (let i = 0; i + 1 < starts.length; i++) {
      const last = starts[i + 1] - 1
      // Lord Howe sets the clock by half an hour, so one of its hours has 90 minutes.
      if (starts[i] >= now - 29 * DAY_MS && zone !== 'Australia/Lord_Howe') expect(clockHour(last)).toBe(clockHour(starts[i]))
      if (starts[i] >= now - 58 * DAY_MS) expect(new Date(last).toDateString()).toBe(new Date(starts[i]).toDateString())
    }
  })

  it('give labels at full times, in order', () => {
    inZone(zone)
    for (const period of PERIOD_IDS) {
      const ticks = axisTicks({ period, now: at(time) })
      expect(ticks.length).toBeGreaterThanOrEqual(3)
      expect(ticks.length).toBeLessThanOrEqual(6)
      expect(ticks.every((tick, i) => i === 0 || tick.at > ticks[i - 1].at)).toBe(true)
    }
  })
})

it('tells the two hours apart that have the same name when the clock goes back', () => {
  inZone('Europe/Berlin')
  // 02:30 summer time and 02:30 winter time.
  expect(clockHour(at('2026-10-25T00:30:00Z'))).toBe(at('2026-10-25T00:00:00Z'))
  expect(clockHour(at('2026-10-25T01:30:00Z'))).toBe(at('2026-10-25T01:00:00Z'))
})

it('labels the axis with times, weekdays or dates', () => {
  inZone('Europe/Berlin')
  const now = at('2026-12-23T21:37:00Z')
  expect(labels('1h', now)).toEqual(['21:00', '21:30', '22:00', '22:30'])
  expect(labels('6h', now)).toEqual(['12:00', '15:00', '18:00', '21:00'])
  expect(labels('24h', now)).toEqual(['Tue 00:00', '12:00', 'Wed 00:00', '12:00'])
  expect(labels('7d', now)).toEqual(['Thu 00:00', 'Sun 00:00', 'Wed 00:00', 'Sat 00:00', 'Tue 00:00'])
  expect(labels('30d', now)).toEqual(['25 Oct', '8 Nov', '22 Nov', '6 Dec', '20 Dec'])
  expect(formatPoint(now, '1h')).toBe('Wed 22:37')
  expect(formatPoint(now, '7d')).toBe('Wed 23 Dec, 22:37')
})

it('finds the closest boundary', () => {
  const starts = [0, 10, 20, 100]
  expect([-5, 0, 4, 6, 10, 59, 61, 100, 500].map(time => slotsUntil(starts, time))).toEqual([0, 0, 0, 1, 1, 2, 3, 3, 3])
  expect(slotsUntil([], 5)).toBe(0)
})

describe('while the view stays open', () => {
  const loaded = at('2026-12-23T21:37:00Z')
  const starts = buildSlotStarts(loaded)
  const from = (period: ProgressPeriod, now: number) => starts[progressWindow(starts, period, now).current.start]

  it('moves the period on without new slots', () => {
    expect(from('1h', loaded)).toBe(loaded - HOUR_MS)
    expect(from('1h', loaded + 20 * MINUTE_MS)).toBe(loaded - 40 * MINUTE_MS)
    const later = progressWindow(starts, '1h', loaded + 90 * MINUTE_MS)
    // Nothing is known to have happened since, and the hour before is half over.
    expect(later.current.start).toBe(later.current.end)
    expect(starts[later.previous.start]).toBe(loaded - 30 * MINUTE_MS)
  })

  it('stays where it was when the clock is set back', () => {
    const { now, current } = progressWindow(starts, '6h', loaded - 5 * HOUR_MS)
    expect(now).toBe(loaded)
    expect(starts[current.start]).toBe(loaded - 6 * HOUR_MS)
  })

  it('marks work as quiet once four hours are over', () => {
    const quiet = (minutes: number, later: number) => quietFor(minutes, { slotStarts: starts, now: loaded + later * MINUTE_MS })
    expect(quiet(239, 0)).toBeNull()
    expect(quiet(239, 1)).toBe('4 hours')
    expect(quiet(3 * 24 * 60, 0)).toBe('3 days')
  })
})

it('names the day of closed plans for periods up to 24 hours', () => {
  inZone('Europe/Berlin')
  const now = at('2026-12-23T04:00:00Z')
  expect(closedHeading({ period: '1h', now })).toBe('Closed today')
  expect(closedHeading({ period: '6h', now })).toBe('Closed since yesterday')
  expect(closedHeading({ period: '24h', now })).toBe('Closed since yesterday')
  expect(closedHeading({ period: '30d', now })).toBe('Closed in the last 30 days')
})
