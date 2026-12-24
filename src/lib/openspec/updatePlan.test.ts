import { describe, expect, it } from 'vitest'
import { canGoUnanswered, updateQuestions, type UpdatePlan } from './updatePlan'

const plan = (rest: Partial<UpdatePlan>): UpdatePlan => ({ asks: true, changes: [], failures: [], notes: [], ...rest })
const note = (code: string) => ({ code, message: '' })
const texts = (rest: Partial<UpdatePlan>) => updateQuestions(plan(rest)).map(question => question.text)

describe('the questions of an update', () => {
  it('tells moving the skills from setting them up', () => {
    expect(texts({ globalSkills: { write: 'possible', changes: [] } })).toEqual(['Move the skills of this project to your home folder, for all projects?'])
    expect(texts({ globalSkills: { write: 'possible', toolSelectionPending: true, changes: [] } })).toEqual(['Set up OpenSpec skills for all projects on this computer?'])
  })

  it('names every question, and one it cannot name', () => {
    expect(texts({ globalSkills: { write: 'possible', changes: [] }, notes: [note('legacy-artifacts'), note('legacy-tool-directories')] })).toHaveLength(3)
    expect(texts({})).toEqual(['OpenSpec asks a question that its preview does not name.'])
  })

  it('needs an answer for edited skills in the home folder', () => {
    const edited = plan({ globalSkills: { write: 'possible', changes: [] }, notes: [note('global-skills')] })
    expect(updateQuestions(edited).map(question => question.text)).toEqual(['Replace skills in your home folder that contain edits?'])
    expect(canGoUnanswered(edited)).toBe(false)
    expect(canGoUnanswered(plan({ notes: [note('legacy-artifacts')] }))).toBe(true)
  })
})
