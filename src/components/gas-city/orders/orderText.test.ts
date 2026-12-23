import { expect, it } from 'vitest'
import running from '../fixtures/running.json'
import { whenText } from './orderText'

it('puts the recorded triggers into words', () => {
  const texts = Object.fromEntries(running.list_city_orders.orders.map(order => [order.name, whenText(order)]))
  expect(texts).toMatchObject({
    hello: 'Every minute',
    fails: 'Only when you run it',
    nightly: 'Every day at 03:00',
    'beads-health': 'Every 30 seconds',
    'mol-dog-backup': 'Every 6 hours',
    'mol-dog-stale-db': 'Every 4 hours',
    'nudge-on-route': 'When a bead changes',
  })
})

it('keeps schedules it cannot explain', () => {
  const cron = (when: string) => whenText({ trigger: 'cron', when })
  expect(cron('*/15 * * * *')).toBe('Every 15 minutes')
  expect(cron('30 9 * * 1-5')).toBe('Monday to Friday at 09:30')
  expect(cron('0 9 * * 1')).toBe('Every Monday at 09:00')
  expect(cron('5 * * * *')).toBe('Every hour at 05 minutes past')
  expect(cron('0 9 1 * *')).toBe('On the schedule 0 9 1 * *')
  expect(cron('0 9,17 * * *')).toBe('On the schedule 0 9,17 * * *')
  expect(cron('@daily')).toBe('On the schedule @daily')
  expect(whenText({ trigger: 'cooldown', when: '1h30m' })).toBe('Every 1 hour 30 minutes')
  expect(whenText({ trigger: 'cooldown', when: 'soon' })).toBe('Every soon')
  expect(whenText({ trigger: 'tide', when: 'high' })).toBe('tide high')
  expect(whenText({ trigger: null, when: null })).toBe('Unknown')
})
