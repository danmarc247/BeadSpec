import { describe, expect, it } from 'vitest'
import type { ImportIssue, ImportPreview, ImportTask } from '../../bindings'
import {
  answer, answerOf, answersFor, importLabel, importSummary, possibleFirst, startDraft, toChoices, toggleCreate, toggleFirst, waiting,
} from './importPlan'

const issue = (id: string, status = 'open'): ImportIssue => ({ id, title: `Issue ${id}`, status, labels: [], waits_for: [] })
const task = (line: number, values: Partial<ImportTask> = {}): ImportTask => ({
  file: 'tasks.md', line, number: `1.${line}`, text: `Task ${line}`, section: null, done: false, state: 'new', issues: [], new_title: null, after: [], ...values,
})
const preview = (tasks: ImportTask[], values: Partial<ImportPreview> = {}): ImportPreview => ({
  epic: null, epic_title: 'OpenSpec: berths', labels: ['openspec:berths'], tasks, removed: [], other: [], fingerprint: 'f1', ...values,
})
const lines = (order: ReturnType<typeof waiting>) => Object.fromEntries([...order].map(([line, { waitsFor }]) => [line, waitsFor.map(first => first.line)]))

describe('the choices of an import', () => {
  it('starts with an issue for each new task, and leaves everything else alone', () => {
    const plan = preview([
      task(1), task(2, { after: [1] }), task(3, { state: 'done', done: true }),
      task(4, { state: 'rewritten', issues: [issue('a')], new_title: '1.4 Task 4' }),
      task(5, { state: 'linked', issues: [issue('b')] }),
    ])
    expect(toChoices(plan, startDraft(plan))).toEqual({ fingerprint: 'f1', create: [{ line: 1, after: [] }, { line: 2, after: [1] }], rename: [] })
  })

  it('sets the order from the texts, one after another, or not at all', () => {
    const plan = preview([task(1), task(2), task(3, { after: [1] })])
    const draft = startDraft(plan)
    expect(lines(waiting(plan, draft))).toEqual({ 1: [], 2: [], 3: [1] })
    expect(lines(waiting(plan, { ...draft, order: 'chain' }))).toEqual({ 1: [], 2: [1], 3: [2] })
    expect(lines(waiting(plan, { ...draft, order: 'none' }))).toEqual({ 1: [], 2: [], 3: [] })
  })

  it('closes the gap in a chain when a task is left out', () => {
    const plan = preview([task(1), task(2), task(3)])
    const draft = toggleCreate({ ...startDraft(plan), order: 'chain' }, [2], false)
    expect(lines(waiting(plan, draft))).toEqual({ 1: [], 3: [1] })
  })

  it('names what a task would wait for when that is left out, and brings it back', () => {
    const plan = preview([task(1), task(2, { after: [1] })])
    const without = toggleCreate(startDraft(plan), [1], false)
    expect(waiting(plan, without).get(2)).toEqual({ waitsFor: [], leftOut: [plan.tasks[0]] })
    expect(toChoices(plan, without).create).toEqual([{ line: 2, after: [] }])
    expect(lines(waiting(plan, toggleCreate(without, [1], true)))).toEqual({ 1: [], 2: [1] })
  })

  it('keeps the order of the other tasks when one is changed by hand', () => {
    const plan = preview([task(1), task(2), task(3)])
    const draft = toggleFirst(plan, { ...startDraft(plan), order: 'chain' }, 3, 1)
    expect(draft.order).toBe('custom')
    expect(lines(waiting(plan, draft))).toEqual({ 1: [], 2: [1], 3: [1, 2] })
    expect(lines(waiting(plan, toggleFirst(plan, draft, 3, 2)))).toEqual({ 1: [], 2: [1], 3: [1] })
  })

  it('offers only tasks that do not wait for this one, and that have an open issue or get one', () => {
    const plan = preview([
      task(1), task(2, { after: [1] }), task(3, { after: [2] }),
      task(4, { state: 'linked', issues: [issue('a')] }), task(5, { state: 'linked', issues: [issue('b', 'closed')] }),
      task(6, { state: 'unclear', issues: [issue('c')] }), task(7),
    ])
    const draft = toggleCreate(startDraft(plan), [7], false)
    expect(possibleFirst(plan, draft, 1).map(first => first.line)).toEqual([4])
    expect(possibleFirst(plan, draft, 3).map(first => first.line)).toEqual([1, 2, 4])
  })

  it('renames an issue, creates another one, or keeps it', () => {
    const changed = task(1, { state: 'rewritten', issues: [issue('a')], new_title: '1.1 Task 1' })
    const plan = preview([changed], { epic: issue('e') })
    const draft = startDraft(plan)
    expect(answersFor(changed)).toEqual(['keep', 'rename', 'create'])
    expect(answersFor(task(1, { state: 'renumbered', issues: [issue('a')], new_title: 'x' }))).toEqual(['keep', 'rename'])
    expect(answersFor(task(1, { state: 'rewritten', issues: [issue('a', 'closed')] }))).toEqual(['keep', 'create'])
    expect(answerOf(changed, draft)).toBe('keep')

    const renamed = answer(draft, changed, 'rename')
    expect([answerOf(changed, renamed), toChoices(plan, renamed)]).toEqual(['rename', { fingerprint: 'f1', create: [], rename: ['a'] }])
    const created = answer(renamed, changed, 'create')
    expect([answerOf(changed, created), toChoices(plan, created)]).toEqual(['create', { fingerprint: 'f1', create: [{ line: 1, after: [] }], rename: [] }])
    expect(answerOf(changed, answer(created, changed, 'keep'))).toBe('keep')
  })

  it('says what will happen', () => {
    const plan = preview([task(1), task(2)])
    expect([importSummary(plan, startDraft(plan)), importLabel(startDraft(plan))]).toEqual(['Creates 1 epic and 2 issues.', 'Create 2 issues'])

    const changed = task(2, { state: 'rewritten', issues: [issue('a')], new_title: '1.2 Task 2' })
    const second = preview([task(1), changed], { epic: issue('e'), removed: [issue('b')] })
    expect(importSummary(second, startDraft(second))).toBe('Creates 1 issue in the epic e. 2 issues stay as they are.')
    const both = answer(startDraft(second), changed, 'rename')
    expect([importSummary(second, both), importLabel(both)]).toEqual([
      'Creates 1 issue in the epic e. Renames 1 issue. 1 issue stays as it is.', 'Create 1 issue and rename 1',
    ])
    const nothing = toggleCreate(startDraft(second), [1], false)
    expect([importSummary(second, nothing), importLabel(nothing)]).toEqual(['Nothing is created or changed. 2 issues stay as they are.', 'Import'])
    expect(importLabel(toggleCreate(both, [1], false))).toBe('Rename 1 issue')
  })
})
