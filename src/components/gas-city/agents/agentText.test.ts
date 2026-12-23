import { expect, it } from 'vitest'
import { setUpAs, sizeText } from './agentText'

it('explains the size of a pool', () => {
  expect(sizeText('scaled (min=0, max=2)')).toBe('Up to 2 sessions at once')
  expect(sizeText('scaled (min=0, max=1)')).toBe('One session at most')
  expect(sizeText('scaled (min=1, no maximum)')).toBe('As many sessions as the work needs')
  expect(sizeText('fixed')).toBeNull()
  expect(sizeText(null)).toBeNull()
})

it('names the setup of an agent that goes by an alias', () => {
  expect(setUpAs({ name: 'sky', pool: 'helper' })).toBe('Set up as helper')
  expect(setUpAs({ name: 'alpha/worker-1', pool: 'alpha/worker' })).toBeNull()
  expect(setUpAs({ name: 'mayor', pool: null })).toBeNull()
})
