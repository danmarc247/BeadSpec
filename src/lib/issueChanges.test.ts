import { describe, expect, it } from 'vitest'
import type { IssueChange } from '../bindings'
import { changedText, dayAfter, describeChange, describeRefusal, noUndoReason, willChange, withChange, type IssueInfo } from './issueChanges'

const issue: IssueInfo = {
  id: 'H-1', title: 'Paint', status: 'open', priority: 2, assignee: null, labels: ['dock'], task_type: 'task',
}

describe('issue changes', () => {
  it('knows which issues a change leaves alone', () => {
    const same: IssueChange[] = [
      { kind: 'status', status: 'open' },
      { kind: 'priority', priority: 2 },
      { kind: 'assignee', assignee: null },
      { kind: 'add_label', label: 'dock' },
      { kind: 'remove_label', label: 'pier' },
      { kind: 'plan', plan: null },
    ]
    const different: IssueChange[] = [
      { kind: 'status', status: 'blocked' },
      { kind: 'priority', priority: 0 },
      { kind: 'assignee', assignee: 'ann' },
      { kind: 'add_label', label: 'pier' },
      { kind: 'remove_label', label: 'dock' },
      { kind: 'plan', plan: 'wind-warnings' },
      { kind: 'put_off', until: '2027-01-04' },
      { kind: 'close', reason: null, force: false },
    ]
    expect(same.map(change => willChange(issue, change))).toEqual(same.map(() => false))
    expect(different.map(change => willChange(issue, change))).toEqual(different.map(() => true))
    expect(willChange({ ...issue, status: 'closed' }, { kind: 'close', reason: null, force: false })).toBe(false)
  })

  it('says what a change does and what it did', () => {
    expect(describeChange({ kind: 'status', status: 'in_progress' })).toBe('Set status to In Progress')
    expect(describeChange({ kind: 'assignee', assignee: null })).toBe('Remove the assignee')
    expect(changedText({ kind: 'priority', priority: 1 }, 'H-1')).toBe('H-1: priority is now P1 High')
    expect(changedText({ kind: 'close', reason: null, force: false }, '3 issues')).toBe('3 issues: closed')
  })

  it('moves an issue from one plan to another, and keeps its other labels', () => {
    const planned = { ...issue, labels: ['dock', 'openspec:old', 'openspec:paused'] }
    expect(withChange(planned, { kind: 'plan', plan: 'wind-warnings' }).labels).toEqual(['dock', 'openspec:paused', 'openspec:wind-warnings'])
    expect(withChange(planned, { kind: 'plan', plan: null }).labels).toEqual(['dock', 'openspec:paused'])
    expect(changedText({ kind: 'plan', plan: 'wind-warnings' }, 'H-1')).toBe('H-1: now part of the plan Wind warnings')
  })

  it('names every reason at once, because closing anyway overrides them all', () => {
    expect(describeRefusal({ blockers: ['H-2', 'H-3'], open_children: ['H-1.1'], held_by: 'ann' }))
      .toBe('Blocked by H-2, H-3. 1 open child issue: H-1.1. ann is working on it.')
  })

  it('offers no undo for a closed gate', () => {
    const close: IssueChange = { kind: 'close', reason: null, force: false }
    expect(noUndoReason([issue], close)).toBeNull()
    expect(noUndoReason([issue, { ...issue, task_type: 'gate' }], close)).toMatch(/cannot be undone/)
    expect(noUndoReason([{ ...issue, task_type: 'gate' }], { kind: 'status', status: 'closed' })).toMatch(/cannot be undone/)
    expect(noUndoReason([{ ...issue, task_type: 'gate' }], { kind: 'priority', priority: 1 })).toBeNull()
  })

  it('counts days in local time', () => {
    expect(dayAfter(new Date(2026, 11, 31, 23, 30), 1)).toBe('2027-01-01')
  })
})
