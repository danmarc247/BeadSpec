import { describe, expect, it } from 'vitest'
import type { ChangeSource, ReviewComment, SpecReview } from '../../bindings'
import { buildFeedbackPrompt, feedbackCount } from './feedback'
import { parseMainSpec } from './parseSpec'
import {
  diffView, editProblem, matchesFilter, orphanedComments, readChange, readRequirement, reviewItems, reviewProgress,
} from './review'

const requirement = (name: string, rule = 'The system SHALL work.', scenario = 'It works') =>
  `### Requirement: ${name}\n${rule}\n\n#### Scenario: ${scenario}\n- **WHEN** it runs\n- **THEN** it works\n\n`
const main = (...names: string[]) => `# auth\n\n## Purpose\n\nSigning in.\n\n## Requirements\n\n${names.map(name => requirement(name)).join('')}`
const file = (path: string, text: string) => ({ path, text, hash: 'h' })

function source(delta: string, mainText: string | null = null, extra: Partial<ChangeSource> = {}): ChangeSource {
  return {
    change: 'add-keys', is_archived: false, documents: [],
    capabilities: [{
      id: 'auth',
      delta: file('openspec/changes/add-keys/specs/auth/spec.md', delta),
      main: mainText === null ? null : file('openspec/specs/auth/spec.md', mainText),
    }],
    ...extra,
  }
}
const comment = (extra: Partial<ReviewComment>): ReviewComment =>
  ({ id: 'c1', requirement: 'auth\nKeys', scenario: null, body: 'Why?', created_at: 0, resolved: false, anchor: null, batch_id: null, ...extra })

describe('readChange', () => {
  it('tells new capabilities from changed ones and finds what each requirement replaces', () => {
    expect(readChange(source(`## ADDED Requirements\n\n${requirement('Keys')}`)).capabilities[0]).toMatchObject({ isNew: true })

    const { capabilities, requirements } = readChange(source(
      `## MODIFIED Requirements\n\n${requirement('Login', 'New rule SHALL.')}## REMOVED Requirements\n\n### Requirement: Fax\n**Reason**: gone\n\n## RENAMED Requirements\n\n- FROM: \`### Requirement: Out\`\n- TO: \`### Requirement: Logout\`\n`,
      main('Login', 'Fax', 'Out'),
    ))
    expect(capabilities[0].isNew).toBe(false)
    expect(requirements.map(r => [r.requirement.name, r.original?.name, r.warning])).toEqual([
      ['Login', 'Login', null], ['Fax', 'Fax', null], ['Logout', 'Out', null],
    ])
  })

  it('warns when the main spec does not fit', () => {
    const warning = (delta: string, text: string | null) => readChange(source(delta, text)).requirements[0].warning
    const modified = `## MODIFIED Requirements\n\n${requirement('Login')}`
    expect(warning(modified, main('Other'))).toContain('has no requirement “Login”')
    expect(warning(modified, main('login'))).toContain('calls this requirement “login”')
    expect(warning(modified, null)).toContain('no main spec')
    expect(warning(modified, requirement('Login'))).toContain('not under “## Requirements”')
    expect(warning(`## ADDED Requirements\n\n${requirement('Login')}`, main('Login'))).toContain('already has')
  })

  it('does not compare an archived change with specs that already contain it', () => {
    const [login] = readChange(source(`## MODIFIED Requirements\n\n${requirement('Login')}`, main('Login'), { is_archived: true })).requirements
    expect(login).toMatchObject({ original: null, warning: null })
  })

  it('gives repeated names their own keys', () => {
    const { requirements } = readChange(source(`## ADDED Requirements\n\n${requirement('Keys')}${requirement('Keys', 'Other SHALL.')}`))
    expect(new Set(requirements.map(r => r.key)).size).toBe(2)
  })
})

describe('reviewItems', () => {
  const read = (rule: string) => readChange(source(`## ADDED Requirements\n\n${requirement('Keys', rule)}${requirement('Audit')}`))
  const before = read('Keys SHALL expire.')
  const accepted = { hash: before.requirements[0].hash, text: before.requirements[0].requirement.text, at: 1 }
  const review: SpecReview = { accepted: { 'auth\nKeys': accepted }, comments: [comment({}), comment({ id: 'c2', requirement: 'auth\nGone' })], review_state: 'open', next_batch_id: 1, batches: [], artifact_snapshots: {} }

  it('notices edits after acceptance, but not blank lines', () => {
    expect(reviewItems(before, review).map(item => item.state)).toEqual(['accepted', 'open'])
    expect(reviewItems(read('Keys SHALL expire.  \n'), review)[0].state).toBe('accepted')
    expect(reviewItems(read('Keys SHALL expire after a day.'), review)[0].state).toBe('changed')
  })

  it('a requirement that is now removed instead of added needs a new look', () => {
    const removed = readChange(source(`## REMOVED Requirements\n\n${requirement('Keys', 'Keys SHALL expire.')}`, main('Keys')))
    expect(reviewItems(removed, review)[0].state).toBe('changed')
  })

  it('counts progress, filters and keeps comments of requirements that are gone', () => {
    const items = reviewItems(before, review)
    expect(reviewProgress(items)).toEqual({ accepted: 1, changed: 0, total: 2, openComments: 1 })
    expect(items.filter(item => matchesFilter(item, 'open')).map(item => item.requirement.name)).toEqual(['Audit'])
    expect(items.filter(item => matchesFilter(item, 'commented')).map(item => item.requirement.name)).toEqual(['Keys'])
    expect(orphanedComments(before, review).map(c => c.id)).toEqual(['c2'])
  })
})

describe('diffView', () => {
  const read = (text: string) => parseMainSpec(`## Requirements\n\n${text}`).requirements[0]
  const example = (name: string, then = 'it works') => `#### Scenario: ${name}\n- **WHEN** ${name} runs\n- **THEN** ${then}\n\n`

  it('matches examples by name, then by steps', () => {
    const before = read(`### Requirement: A\nRule.\n\n${example('one')}${example('two')}${example('three')}#### Scenario: Old name\n- **WHEN** x\n- **THEN** y\n`)
    const after = read(`### Requirement: A\nRule.\n\n${example('one')}${example('three', 'it fails')}#### Scenario: New name\n- **WHEN** x\n- **THEN** y\n\n${example('four')}`)
    expect(diffView(before, after).scenarios.map(s => [s.side, s.name, s.oldName])).toEqual([
      ['same', 'one', null], ['removed', 'two', null], ['changed', 'three', null], ['changed', 'New name', 'Old name'], ['added', 'four', null],
    ])
  })
})

describe('editing text', () => {
  it('accepts exactly one requirement', () => {
    expect(editProblem(requirement('Keys'), 'added')).toBeNull()
    expect(editProblem('### Requirement: Fax\n**Reason**: gone', 'removed')).toBeNull()
    expect(editProblem('The system SHALL work.', 'added')).toContain('Start with')
    expect(editProblem(requirement('Keys') + requirement('More'), 'added')).toContain('one requirement')
    expect(editProblem(`${requirement('Keys')}## Notes\n`, 'added')).toContain('new section')
    expect(editProblem(`${requirement('Keys')}\`\`\`sh\n# a comment\n\`\`\`\n`, 'added')).toBeNull()
  })

  it('reads an accepted version on its own', () => {
    expect(readRequirement(requirement('Keys'))?.scenarios).toHaveLength(1)
    expect(readRequirement('- FROM: `### Requirement: A`')).toBeNull()
  })
})

describe('buildFeedbackPrompt', () => {
  const change = readChange(source(`## ADDED Requirements\n\n${requirement('Keys')}${requirement('Audit')}`))
  const review: SpecReview = {
    accepted: { 'auth\nAudit': { hash: change.requirements[1].hash, text: '', at: 1 } },
    comments: [
      comment({ body: 'Which length?\n\nAlso say who can revoke.' }),
      comment({ id: 'c2', scenario: 'It works', body: 'Too vague' }),
      comment({ id: 'c3', body: 'Already fixed', resolved: true }),
      comment({ id: 'c4', requirement: 'auth\nOld', body: 'Where did it go?' }),
    ],
    review_state: 'open',
    next_batch_id: 1,
    batches: [],
    artifact_snapshots: {},
  }
  const items = reviewItems(change, review)
  const orphans = orphanedComments(change, review)
  const prompt = buildFeedbackPrompt({ change, items, orphans, questions: [{ path: 'design.md', line: 4, question: 'Which port?', answer: null }] })

  it('names files, requirements and examples and leaves out what is settled', () => {
    expect(feedbackCount({ items, orphans })).toBe(3)
    expect(prompt).toMatchInlineSnapshot(`
      "Revise the OpenSpec change \`add-keys\` according to my review comments.

      Edit only the files of this change. Do not write code yet. If a comment is unclear or you disagree, ask me instead of guessing.

      ## openspec/changes/add-keys/specs/auth/spec.md

      ### Requirement: Keys

      1. Whole requirement:

      > Which length?
      >
      > Also say who can revoke.

      2. Scenario “It works”:

      > Too vague

      ## Requirements that are no longer in the change

      ### Old (auth)

      3. Whole requirement:

      > Where did it go?

      ## Open questions

      These questions have no answer yet. Ask me about each one and write my answer next to it.

      - Which port? (design.md, line 5)

      ## Accepted requirements

      I accepted these. Do not change their text unless a comment above makes it necessary, and tell me if you do.

      - Audit (auth)

      ## When you are done

      Run \`openspec validate add-keys --strict\` and fix what it reports. Then answer each numbered comment in one sentence: what you changed, or why not.
      "
    `)
  })
})
