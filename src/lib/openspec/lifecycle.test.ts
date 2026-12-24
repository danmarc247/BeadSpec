import { describe, expect, it } from 'vitest'
import { draftProblem, hookLabel, movedUp, suggestActionId, withAction, withoutAction, type ActionDraft } from './lifecycle'

const action = (id: string) => ({ id, title: id, description: '', instructions: 'Do it' })
const at = (hook: string, id: string, mode = 'suggest') => ({ hook, action: id, mode })
const settings = {
  actions: [action('test'), action('tell')],
  triggers: [at('change.archive.before', 'test'), at('change.archive.before', 'tell', 'auto'), at('change.create.before', 'test')],
}
const draft = (values: Partial<ActionDraft>): ActionDraft => ({ ...action('test'), triggers: [], ...values })

describe('lifecycle settings', () => {
  it('changes an action and keeps the order of its steps', () => {
    const changed = withAction(settings, draft({ title: 'Test twice', triggers: [{ hook: 'change.apply.completed', mode: 'auto' }, { hook: 'change.archive.before', mode: 'auto' }] }))
    expect(changed.actions.map(({ title }) => title)).toEqual(['Test twice', 'tell'])
    expect(changed.triggers).toEqual([at('change.archive.before', 'test', 'auto'), at('change.archive.before', 'tell', 'auto'), at('change.apply.completed', 'test', 'auto')])
  })

  it('adds, removes and moves actions', () => {
    const added = withAction(settings, draft({ id: 'new', triggers: [{ hook: 'custom.release', mode: 'suggest' }] }))
    expect([added.actions.length, added.triggers[added.triggers.length - 1]]).toEqual([3, at('custom.release', 'new')])
    expect(withoutAction(settings, 'test')).toEqual({ actions: [action('tell')], triggers: [at('change.archive.before', 'tell', 'auto')] })
    expect(movedUp(settings, 'change.archive.before', 'tell').triggers.map(trigger => trigger.action)).toEqual(['tell', 'test', 'test'])
    expect(movedUp(settings, 'change.archive.before', 'test')).toEqual(settings)
  })

  it('says what is missing', () => {
    expect(draftProblem(draft({}))).toBeNull()
    expect(draftProblem(draft({ title: ' ' }))).toContain('title')
    expect(draftProblem(draft({ instructions: '' }))).toContain('instructions')
    expect(draftProblem(draft({ triggers: [{ hook: 'custom.My Step', mode: 'auto' }] }))).toContain('lowercase')
    expect(draftProblem(draft({ triggers: [{ hook: 'custom.review.done', mode: 'auto' }] }))).toBeNull()
    expect(draftProblem(draft({ triggers: [{ hook: 'custom.a', mode: 'auto' }, { hook: 'custom.a', mode: 'auto' }] }))).toContain('twice')
  })

  it('names actions and steps', () => {
    expect(suggestActionId('Führe die Tests aus!', [])).toBe('fuhre-die-tests-aus')
    expect(suggestActionId('Test', ['test', 'test-2'])).toBe('test-3')
    expect(hookLabel('change.archive.before')).toBe('Before a change is archived')
    expect(hookLabel('custom.release.done')).toBe('Own step “release.done”')
  })
})
