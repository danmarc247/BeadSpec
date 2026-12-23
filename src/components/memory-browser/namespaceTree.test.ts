import { expect, it } from 'vitest'
import { buildNamespaceTree, notesIn } from './namespaceTree'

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
  expect(tree[2].path).toBe('branch:main,repo:harbor,ts:1')
})

it('puts old and new keys in the same place', () => {
  const tree = buildNamespaceTree(['branch:main|type:note', 'branch:main,type:note'])
  expect(tree.map(({ path, count }) => [path, count])).toEqual([['branch:main', 2], ['branch:main,type:note', 2]])
})

it('finds the notes below a prefix, part by part', () => {
  const keys = ['branch:main,type:note', 'branch:main|type:note|ts:1', 'branch:main-2,type:note', 'branch:x,issue:harbor-1']
  const find = (namespace: string) => notesIn(keys, namespace, key => key)
  expect(find('branch:main')).toEqual(keys.slice(0, 2))
  expect(find('branch:main,type:note')).toEqual(keys.slice(0, 2))
  expect(find('issue:harbor-1')).toEqual([keys[3]])
  expect(find('issue:harbor')).toEqual([])
})
