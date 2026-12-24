import { beforeEach, expect, it } from 'vitest'
import { openIntroduction, useLearnStore } from './learn'
import { finishStep, goToStep, readProgress } from './learnProgress'

beforeEach(() => useLearnStore.setState(useLearnStore.getInitialState(), true))

const progress = (audience: 'manager' | 'developer' = 'manager') =>
  readProgress('beads', useLearnStore.getState().progress.beads, audience)

it('opens an introduction or the list of all', () => {
  openIntroduction('openspec')
  expect(useLearnStore.getState()).toMatchObject({ open: true, page: { kind: 'introductions', id: 'openspec' } })
  openIntroduction()
  expect(useLearnStore.getState().page).toEqual({ kind: 'introductions', id: undefined })
})

it('remembers the place and what is done, for both wordings', () => {
  expect(progress()).toMatchObject({ index: 0, isStarted: false, isFinished: false })
  finishStep('beads', 'issue')
  finishStep('beads', 'issue')
  goToStep('beads', 'ready')
  expect(progress()).toMatchObject({ index: 2, isStarted: true })
  expect([...progress('developer').done]).toEqual(['issue'])
  expect(progress('developer').index).toBe(2)
})

it('is finished when every step is done, in any order', () => {
  for (const { id } of [...progress().steps].reverse()) finishStep('beads', id)
  expect(progress().isFinished).toBe(true)
})

it('goes on after a step was renamed or removed in an update', () => {
  useLearnStore.setState({ progress: { beads: { step: 'gone', done: ['gone', 'issue'] } } })
  expect(progress().index).toBe(0)
  expect(progress().done.size).toBe(1)
})
