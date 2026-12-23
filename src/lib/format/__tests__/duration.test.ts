import { expect, it } from 'vitest'
import { DAY_MS, formatDuration, HOUR_MS, MINUTE_MS } from '../duration'

it.each([
  [-5, 'less than a minute'],
  [59_999, 'less than a minute'],
  [MINUTE_MS, '1 minute'],
  [35 * MINUTE_MS, '35 minutes'],
  [HOUR_MS - 1, '59 minutes'],
  [HOUR_MS, '1 hour'],
  [5.9 * HOUR_MS, '5 hours'],
  [47.9 * HOUR_MS, '47 hours'],
  [2 * DAY_MS, '2 days'],
  [59 * DAY_MS, '59 days'],
  [60 * DAY_MS, '2 months'],
  [800 * DAY_MS, '2 years'],
])('shows %d ms as %s', (ms, text) => expect(formatDuration(ms)).toBe(text))
