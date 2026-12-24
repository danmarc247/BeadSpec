// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query'
import { afterEach, describe, expect, it } from 'vitest'
import type { ImportRecord, ImportResult, IssueState } from '../bindings'
import { useChangeHistory, type IssueEntry } from '../stores/changeHistory'
import { cleanUp, mockBackend } from '../test/render'
import { runImport, undoImport } from './importRunner'

afterEach(async () => {
  await cleanUp()
  useChangeHistory.setState({ entries: [] })
})

const PROJECT = { path: '/projects/harbor', name: 'harbor' }
const CHOICES = { fingerprint: 'f', create: [{ line: 1, after: [] }], rename: [] }
const client = new QueryClient()
const mark = (id: string, revision = '1') => ({ id, revision, labels: [], comments: 0, links: 1 })
const RESULT: ImportResult = {
  epic_id: 'H-e', epic_created: true, created: ['H-1'], renamed: [], problems: [], undo: { created: [mark('H-e'), mark('H-1')], renamed: [] },
}
const entries = () => useChangeHistory.getState().entries

describe('an import', () => {
  it('can be taken back, once', async () => {
    const undone: unknown[] = []
    mockBackend({ handlers: { run_import: () => RESULT, undo_import: ({ record }) => { undone.push(record); return { kind: 'undone' } } } })
    const { entry } = await runImport(client, PROJECT, 'berths', CHOICES)
    expect(entries()).toEqual([entry])
    expect(await Promise.all([undoImport(client, entry!), undoImport(client, entry!)])).toEqual([{ kind: 'undone' }, null])
    expect(undone).toEqual([RESULT.undo])
    expect(entries()).toEqual([])
    expect(await undoImport(client, entry!)).toBeNull()
  })

  it('is not in the history when nothing was imported', async () => {
    mockBackend({ handlers: { run_import: () => ({ ...RESULT, created: [], undo: { created: [], renamed: [] } }) } })
    expect((await runImport(client, PROJECT, 'berths', CHOICES)).entry).toBeNull()
    mockBackend({ handlers: { run_import: () => { throw 'The tasks changed' } } })
    await expect(runImport(client, PROJECT, 'berths', CHOICES)).rejects.toBe('The tasks changed')
    expect(entries()).toEqual([])
  })

  it('stays in the history when the undo could not run, and leaves it when the issues were changed', async () => {
    mockBackend({ handlers: { run_import: () => RESULT, undo_import: () => { throw 'connection lost' } } })
    const { entry } = await runImport(client, PROJECT, 'berths', CHOICES)
    await expect(undoImport(client, entry!)).rejects.toBe('connection lost')
    expect(entries()).toHaveLength(1)
    mockBackend({ handlers: { undo_import: () => ({ kind: 'changed_since', ids: ['H-1'] }) } })
    expect(await undoImport(client, entry!)).toEqual({ kind: 'changed_since', ids: ['H-1'] })
    expect(entries()).toEqual([])
  })

  it('can still be undone after a later change of an issue was undone', async () => {
    const records: ImportRecord[] = []
    mockBackend({ handlers: { run_import: () => RESULT, undo_import: ({ record }) => { records.push(record as ImportRecord); return { kind: 'undone' } } } })
    const { entry } = await runImport(client, PROJECT, 'berths', CHOICES)
    const state = (revision: string): IssueState => ({
      id: 'H-1', issue_type: 'task', status: 'open', priority: 2, assignee: null, labels: [], defer_until: null, close_reason: null, value: null, revision, updated_at: null,
    })
    const { add, moveOn } = useChangeHistory.getState()
    add<IssueEntry>({ kind: 'issues', project: PROJECT, change: { kind: 'priority', priority: 0 }, steps: [{ before: state('1'), after: state('2') }] })
    moveOn(PROJECT.path, state('1'), state('3'))
    await undoImport(client, entry!)
    expect(records[0].created).toEqual([mark('H-e'), mark('H-1', '3')])
  })
})
