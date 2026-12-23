import { expect, it } from 'vitest'
import { reasonText } from '../reasons'

it('says where the issue is named', () => {
  expect(reasonText({ kind: 'issue_id', id: 'x.1', place: 'message' }, 'commit')).toBe('The commit message names x.1')
  expect(reasonText({ kind: 'issue_id', id: 'x.1', place: 'title' }, 'pull')).toBe('The title names x.1')
  expect(reasonText({ kind: 'issue_id', id: 'x.1', place: 'branch_name' }, 'pull')).toBe('The branch name contains x.1')
  expect(reasonText({ kind: 'change_name', slug: 'add-berths', place: 'description' }, 'pull')).toBe('The description names the change add-berths')
})

it('names the label, reference, folder or commit behind a link', () => {
  expect(reasonText({ kind: 'branch', branch: 'feat/a' }, 'commit')).toBe('On the branch feat/a, which is a label of the issue')
  expect(reasonText({ kind: 'branch', branch: 'feat/a' }, 'pull')).toBe('Comes from the branch feat/a, which is a label of the issue')
  expect(reasonText({ kind: 'branch_merge', branch: 'feat/a' }, 'commit')).toBe('Merges the branch feat/a, which is a label of the issue')
  expect(reasonText({ kind: 'external_ref', reference: 'gh-9' }, 'pull')).toBe('The issue has gh-9 as its external reference')
  expect(reasonText({ kind: 'change_files', folder: 'openspec/changes/a' }, 'commit')).toBe('Changes files in openspec/changes/a')
  expect(reasonText({ kind: 'commit', hash: '4c1f0aa9630000' }, 'pull')).toBe('Contains the linked commit 4c1f0aa')
})
