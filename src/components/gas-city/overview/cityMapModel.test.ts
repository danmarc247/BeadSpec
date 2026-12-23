import { expect, it } from 'vitest'
import type { AgentRow } from '../../../bindings'
import running from '../fixtures/running.json'
import { districts, shortName, skyline, uptimeText } from './cityMapModel'

const agents = running.list_city_agents.agents as AgentRow[]
const rigs = running.list_gas_cities.cities[0].rigs

it('groups recorded agents by rig and counts the built-in helpers apart', () => {
  const places = districts(agents, rigs)
  expect(places.map(place => [place.rig, place.agents.map(shortName), place.helpers])).toEqual([
    ['alpha', ['worker-1', 'worker-2'], 1],
    ['beta', ['reviewer'], 1],
    [null, ['sky', 'mayor'], 3],
  ])
  expect(places.reduce((sum, place) => sum + place.agents.length + place.helpers, 0)).toBe(agents.length)
  expect(skyline(places, new Set())[1]).toEqual({ name: 'beta', gone: true, agents: ['suspended'] })
})

it('keeps agents of a rig the files do not mention', () => {
  const stray = { ...agents[0], name: 'gamma/worker', rig: 'gamma', housekeeping: false }
  expect(districts([stray], rigs).map(place => place.rig)).toEqual(['alpha', 'beta', 'gamma'])
})

it('says how long the city has been up', () => {
  expect([20, 90, 3 * 3600 + 240, 72 * 3600].map(uptimeText)).toEqual(['less than a minute', '1 min', '3 h 4 min', '3 days'])
})
