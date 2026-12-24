import { describe, expect, it } from 'vitest'
import { linkGroups, linkName } from './linkNames'

describe('linkName', () => {
  it.each([
    ['blocks', true, 'Waits for'],
    ['blocks', false, 'Needed by'],
    ['supersedes', true, 'Replaced by'],
    ['delegated-from', true, 'Delegated from'],
    ['delegated-from', false, 'Delegated from (from)'],
  ])('%s, outgoing %s: %s', (kind, outgoing, name) => {
    expect(linkName({ kind, outgoing })).toBe(name)
  })
})

describe('linkGroups', () => {
  it('puts links with one meaning together, shows a link in both directions once, and leaves the hierarchy out', () => {
    expect(linkGroups([
      { id: 'a', kind: 'relates-to', outgoing: true },
      { id: 'a', kind: 'relates-to', outgoing: false },
      { id: 'p', kind: 'parent-child', outgoing: true },
      { id: 'b', kind: 'blocks', outgoing: true },
      { id: 'c', kind: 'waits-for', outgoing: true },
    ]).map(({ name, links }) => [name, links.map(({ id }) => id)])).toEqual([
      ['Waits for', ['b', 'c']],
      ['Related to', ['a']],
    ])
  })
})
