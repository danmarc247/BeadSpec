import { expect, it } from 'vitest'
import { isPlainAddress, missingIn, NEW_SOURCE, serverOf, sourceChange, suggestedName, withSuggestion } from './packSource'

it.each([
  ['https://git.example.org/team/Review.git', 'review'],
  ['git@git.example.org:team/packs.git//night watch', 'night-watch'],
  ['/home/me/packs/tool/', 'tool'],
  ['C:\\packs\\tool', 'tool'],
  ['', ''],
])('suggests a name for %s', (source, name) => expect(suggestedName(source)).toBe(name))

it.each([
  ['https://git.example.org:8443/a/b', 'git.example.org'],
  ['git@git.example.org:a/b.git', 'git.example.org'],
  ['ssh://git@git.example.org/a', 'git.example.org'],
  ['github.com/a/b', 'github.com'],
  ['/home/me/a', null],
])('finds the server of %s', (source, server) => expect(serverOf(source)).toBe(server))

it('asks for what is missing, and sends the suggested name', () => {
  expect(missingIn(NEW_SOURCE)).toBe('Enter the address or folder of the pack first.')
  const draft = withSuggestion({ ...NEW_SOURCE, source: ' /packs/tool ' })
  expect(missingIn(draft)).toBeNull()
  expect(sourceChange(draft)).toEqual({ kind: 'add', source: '/packs/tool', name: 'tool', scope: { kind: 'city' }, version: null, commit: null })
  expect(isPlainAddress('http://a.example/b')).toBe(true)
})
