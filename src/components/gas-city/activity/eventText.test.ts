import { expect, it } from 'vitest'
import stopped from '../fixtures/stopped.json'
import { eventIcon, eventText } from './eventText'

it('describes recorded events without internal names', () => {
  const { events } = stopped.list_city_activity
  for (const event of events) expect(eventText(event)).not.toContain(event.kind)
  expect(events.map(eventText)).toContain('Convoy created')
  expect(eventIcon(events.find(event => event.failure)!)).toBe('TriangleAlert')
})

it('still shows a kind it does not know', () => {
  expect(eventText({ kind: 'city.moved_house', subject: 'demo' })).toBe('City moved house: demo')
  expect(eventIcon({ kind: 'city.moved_house', failure: false })).toBe('Dot')
})
