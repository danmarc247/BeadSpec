import { expect, it } from 'vitest'
import { inOrder, isOver, runStatus } from './runText'

const step = (id: string, status: string) => ({
  bead: { id, title: id, status: null, issue_type: null, rig: null, project_path: null }, status, assignee: null,
})

it('puts what is done first and what is skipped last', () => {
  const steps = [step('a', 'skipped'), step('b', 'pending'), step('c', 'active'), step('d', 'completed'), step('e', 'pending')]
  expect(inOrder(steps).map(({ bead }) => bead.id)).toEqual(['d', 'c', 'b', 'e', 'a'])
})

it('shows a status it does not have a word for as it is', () => {
  expect(runStatus('paused')).toEqual({ label: 'paused', tone: 'neutral' })
  expect(['active', 'pending', 'waiting', 'completed', 'failed', 'canceled'].filter(isOver)).toEqual(['completed', 'failed', 'canceled'])
})
