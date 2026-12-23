import { expect, it } from 'vitest'
import { buildNamespaceTree } from './namespaceTree'

it('lists every prefix under its own parent, with the number of keys below it', () => {
  const tree = buildNamespaceTree(['branch:main|repo:harbor|ts:2', 'branch:main-2|repo:harbor', 'branch:main|repo:harbor|ts:1'])
  expect(tree.map(({ name, depth, count }) => [name, depth, count])).toEqual([
    ['branch:main', 0, 2],
    ['repo:harbor', 1, 2],
    ['ts:1', 2, 1],
    ['ts:2', 2, 1],
    ['branch:main-2', 0, 1],
    ['repo:harbor', 1, 1],
  ])
  expect(tree[2].path).toBe('branch:main|repo:harbor|ts:1')
})
