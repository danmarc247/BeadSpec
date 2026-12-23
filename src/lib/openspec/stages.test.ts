import { describe, expect, it } from 'vitest'
import type { ChangePlan } from '../../bindings'
import status from '../../../src-tauri/tests/fixtures/openspec/status.json'
import { changeStages, nextStep, type ChangePosition } from './stages'

const plan = (extra: Partial<ChangePlan> = {}): ChangePlan => ({
  schema: 'spec-driven', planned: true, tasks_done: 0, tasks_total: 5,
  artifacts: status.artifacts.map(a => ({ id: a.id, output: a.outputPath, status: a.status, requires: a.requires, files: [] })),
  ...extra,
})
const unwritten = (states: Record<string, string>) =>
  plan({ planned: false, tasks_total: 0, artifacts: plan().artifacts.map(a => ({ ...a, status: states[a.id] ?? a.status })) })
const at = (extra: Partial<ChangePosition> = {}): ChangePosition => ({
  plan: plan(), isArchived: false, openQuestions: 0, review: { accepted: 4, changed: 0, total: 4, openComments: 0 }, ...extra,
})
const states = (position: ChangePosition) => changeStages(position).map(stage => `${stage.id}:${stage.state}`)

describe('changeStages', () => {
  it('follows the documents of the schema, then review, build and archive', () => {
    expect(states(at())).toEqual([
      'proposal:done', 'specs:done', 'design:done', 'tasks:done', 'review:done', 'build:current', 'archive:waiting',
    ])
    expect(states(at({ plan: plan({ tasks_done: 5 }) }))).toContain('archive:current')
  })

  it('shows documents of an unknown schema and a status from a newer CLI', () => {
    const custom = plan({
      planned: false,
      artifacts: [
        { id: 'threat_model', output: 'threats.md', status: 'needs-refresh', requires: [], files: [] },
        { id: 'sign-off', output: 'sign.md', status: 'blocked', requires: ['threat_model'], files: [] },
      ],
    })
    expect(changeStages(at({ plan: custom })).slice(0, 2)).toEqual([
      { id: 'threat_model', label: 'Threat model', state: 'current', detail: 'Can be written now' },
      { id: 'sign-off', label: 'Sign off', state: 'waiting', detail: 'Needs threat model' },
    ])
    expect(nextStep(at({ plan: custom })).title).toBe('Write the threat model')
  })
})

describe('nextStep', () => {
  it('goes from writing to review, building and archiving', () => {
    const fresh = unwritten({ proposal: 'ready', specs: 'blocked', design: 'blocked', tasks: 'blocked' })
    expect(nextStep(at({ plan: fresh })).title).toBe('Write the proposal')
    expect(nextStep(at({ plan: unwritten({ specs: 'ready', design: 'ready', tasks: 'blocked' }) })).title).toBe('Write the specs and design')

    const open = nextStep(at({ review: { accepted: 1, changed: 1, total: 4, openComments: 1 }, openQuestions: 2 }))
    expect(open).toMatchObject({ title: 'Review the requirements', action: 'review' })
    expect(open.text).toMatch(/^3 requirements are not accepted yet, 1 comment is open and 2 questions have no answer\./)

    expect(nextStep(at())).toMatchObject({ title: 'Start building', text: '5 tasks are open.' })
    expect(nextStep(at({ plan: plan({ tasks_done: 4 }) }))).toMatchObject({ title: 'Finish the tasks', text: '1 task is open.' })
    expect(nextStep(at({ isArchived: true })).action).toBeNull()
  })

  it('offers to archive finished work, reviewed or not', () => {
    const done = nextStep(at({ plan: plan({ tasks_done: 5 }), review: { accepted: 0, changed: 0, total: 4, openComments: 0 } }))
    expect(done.action).toBe('archive')
    expect(done.text).toContain('You have not accepted 4 requirements.')
  })
})
