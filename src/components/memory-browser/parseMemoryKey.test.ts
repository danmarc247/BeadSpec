import { describe, expect, it } from 'vitest'
import { keyWithoutGit, parseMemoryKey } from './parseMemoryKey'

describe('parseMemoryKey', () => {
  it('parses canonical keys and unknown facets', () => {
    const parsed = parseMemoryKey('branch:x|worktree:y|repo:z|openspec:c|issue:i|type:trajectory|outcome:done|ts:1700000000|extra:v')
    expect(parsed.branch).toBe('x')
    expect(parsed.ts).toBe(1700000000)
    expect(parsed.rest.extra).toBe('v')
  })

  it('reads new keys, and leaves commas in old ones alone', () => {
    expect(parseMemoryKey('branch:x,type:note,ts:17')).toMatchObject({ branch: 'x', type: 'note', ts: 17 })
    expect(parseMemoryKey('title:a, b|type:note').rest.title).toBe('a, b')
  })

  it('keeps nonnumeric ts in rest', () => {
    const parsed = parseMemoryKey('ts:soon')
    expect(parsed.ts).toBeUndefined()
    expect(parsed.rest.ts).toBe('soon')
  })
})

describe('keyWithoutGit', () => {
  it('drops only the parts that name a branch, worktree or repo', () => {
    expect(keyWithoutGit('branch:x|worktree:y|repo:z|openspec:c|type:note')).toBe('openspec:c,type:note')
    expect(keyWithoutGit('branch:x|repo:z')).toBe('other')
  })
})
