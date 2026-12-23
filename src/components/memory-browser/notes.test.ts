import { describe, expect, it } from 'vitest'
import type { MemoryEntry } from '../../bindings'
import { groupNotes, noteLabel, notesIn, readNote } from './notes'

const TITLES = new Map([['harbor-1', 'Tide tables drop a row']])
const note = (key: string, updated_at: number | null = 1_700_000_000_000): MemoryEntry => ({ key, namespace: 'default', updated_at })
const read = (key: string, gitViews = true, updated_at?: number | null) => readNote(note(key, updated_at), TITLES, gitViews)

describe('readNote', () => {
  it('names the kind, the issue by its title, the project and the date', () => {
    expect(read('branch:main|worktree:wt|repo:harbor|issue:harbor-1|type:trajectory|outcome:done|ts:1')).toMatchObject({
      kind: 'trajectory', title: 'Work log', about: 'issue:harbor-1', subject: 'Tide tables drop a row',
      issue: 'harbor-1', project: 'harbor', branch: 'main', outcome: 'done', at: 1_700_000_000_000,
    })
  })

  it('names a plan in words, and an issue that is gone by its ID', () => {
    expect(read('openspec:add-berth-reservations,type:validate-history')).toMatchObject({
      title: 'Check of the plan', about: 'openspec:add-berth-reservations', subject: 'Add berth reservations',
    })
    expect(read('issue:gone-7,type:decision').subject).toBe('gone-7')
  })

  it('makes words of a kind it does not know', () => {
    expect(read('type:code_smell-report').title).toBe('Code smell report')
  })

  it('keeps what tells two notes apart, also parts without a name', () => {
    expect(read('type:note,topic:cache keys,ts:5').title).toBe('Note: topic cache keys')
    expect(read('auto-memory-17')).toMatchObject({ title: 'auto-memory-17', kind: '', about: '', subject: null })
    expect(read('ts:5').title).toBe('Note')
  })

  it('leaves out Git details when they are hidden', () => {
    const hidden = read('branch:main,repo:harbor,type:note', false)
    expect(hidden).toMatchObject({ project: undefined, branch: undefined, key: 'type:note' })
    expect(hidden.search).not.toContain('main')
  })

  it('takes the date from the key when Ruflo has none, in seconds or milliseconds', () => {
    expect(read('type:note,ts:1700000000', true, null).at).toBe(1_700_000_000_000)
    expect(read('type:note,ts:1700000000000', true, null).at).toBe(1_700_000_000_000)
    expect(read('type:note', true, null).at).toBeNull()
  })
})

it('puts notes about the same thing together, in the order in which they come', () => {
  const rows = ['type:note', 'issue:harbor-1,type:decision', 'issue:harbor-2', 'issue:harbor-1|type:trajectory'].map(key => read(key))
  expect(groupNotes(rows).map(({ about, notes }) => [about, notes.length])).toEqual([['', 1], ['issue:harbor-1', 2], ['issue:harbor-2', 1]])
})

it('names a note in one line where there is no room for more', () => {
  expect(noteLabel('branch:main|issue:harbor-1|type:decision')).toBe('Decision')
})

it('finds the notes below a prefix, part by part', () => {
  const keys = ['branch:main,type:note', 'branch:main|type:note|ts:1', 'branch:main-2,type:note', 'branch:x,issue:harbor-1']
  const find = (namespace: string) => notesIn(keys, namespace, key => key)
  expect(find('branch:main')).toEqual(keys.slice(0, 2))
  expect(find('branch:main,type:note')).toEqual(keys.slice(0, 2))
  expect(find('issue:harbor-1')).toEqual([keys[3]])
  expect(find('issue:harbor')).toEqual([])
})
