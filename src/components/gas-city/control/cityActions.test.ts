import { describe, expect, it } from 'vitest'
import type { CityState } from '../../../bindings'
import { agentAction, cityAction, powerAction, rigAction, sessionActions, type CityAction } from './cityActions'

const CITY = '/home/dev/port-city'
const session = { id: 's1', title: 'harbor/coder-1', state: 'active', live: true, provider: 'Codex' }
const agent = { name: 'harbor/coder-1', pool: 'harbor/coder', state: 'idle', provider: 'Codex' } as const
const city = (state: CityState) => ({ name: 'port-city', path: CITY, state })
const labels = (actions: CityAction[]) => actions.map(({ label }) => label)

describe('the question before an action', () => {
  const pauses = [agentAction(CITY, agent), rigAction(CITY, { name: 'harbor', suspended: false }), cityAction(city('running'), false)]
  const resumes = [agentAction(CITY, { ...agent, state: 'suspended' }), rigAction(CITY, { name: 'harbor', suspended: true }), cityAction(city('running'), true)]

  it('is left out where the action can be undone', () => {
    for (const { question, undo } of [...pauses, sessionActions(CITY, session)[0]]) {
      expect(question).toBeUndefined()
      expect(undo).toBeDefined()
    }
  })

  it('names the cost of everything that lets agents work again', () => {
    const starts = [...resumes, sessionActions(CITY, { ...session, live: false })[0], powerAction(city('stopped'))]
    for (const { question } of starts) expect(question?.text).toMatch(/your .*accounts? and can cost money/)
  })

  it('is marked as final only for the end of a conversation', () => {
    const all = [...pauses, ...resumes, ...sessionActions(CITY, session), powerAction(city('running')), powerAction(city('stopped'))]
    expect(labels(all.filter(({ question }) => question?.isFinal))).toEqual(['End conversation…'])
  })

  it('announces a question with three dots', () => {
    const all = [...pauses, ...resumes, ...sessionActions(CITY, session), powerAction(city('running'))]
    for (const { label, question } of all) expect(label.endsWith('…'), label).toBe(question !== undefined)
  })
})

it('pauses the pool, because one of its agents cannot be paused alone', () => {
  const action = agentAction(CITY, agent)
  expect(action.change).toEqual({ kind: 'pause_agent', name: 'harbor/coder' })
  expect(action.label).toBe('Pause all of harbor/coder')
  expect(agentAction(CITY, { ...agent, name: 'mayor', pool: null }).change).toEqual({ kind: 'pause_agent', name: 'mayor' })
})

it('offers for a session what fits its state', () => {
  expect(labels(sessionActions(CITY, session))).toEqual(['Put to sleep', 'Restart…', 'End conversation…'])
  expect(labels(sessionActions(CITY, { ...session, state: 'suspended', live: false }))).toEqual(['Wake…', 'End conversation…'])
  expect(sessionActions(CITY, { ...session, state: 'closed', live: false })).toEqual([])
})

it('says that other cities start too when Gas City is off', () => {
  expect(powerAction(city('supervisor_off')).question?.text).toContain('every other city')
  expect(powerAction(city('stopped')).question?.text).not.toContain('every other city')
  expect(powerAction(city('stopped')).command).toBe(`gc start ${CITY}`)
})
