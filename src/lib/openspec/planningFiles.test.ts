import { describe, expect, it } from 'vitest'
import type { PlanArtifact } from '../../bindings'
import { capabilityProblem, deltaTemplate, documentRows, exampleFor, newFileProblem } from './planningFiles'

const artifact = (id: string, output: string, files: string[] = [], requires: string[] = [], status = files.length ? 'done' : 'ready'): PlanArtifact =>
  ({ id, output, files, requires, status })

describe('documents of a change', () => {
  it('shows what is written, what is missing and what the workflow does not name', () => {
    const rows = documentRows({
      artifacts: [
        artifact('proposal', 'proposal.md', ['proposal.md']),
        artifact('specs', 'specs/**/*.md', [], ['proposal']),
        artifact('test-plan', 'test-plan.md', [], ['proposal', 'specs'], 'blocked'),
        artifact('notes', 'notes/*.md', ['notes/a.md']),
        artifact('design', 'design.md', [], [], 'skipped'),
      ],
    }, ['proposal.md', 'notes/a.md', 'README.md'])
    expect(rows.map(({ label, files, detail, create }) => [label, files.length, detail, create])).toEqual([
      ['Proposal', 1, null, null],
      ['Specs', 0, 'Not written', null],
      ['Test plan', 0, 'Not written. Usually follows specs.', 'test-plan.md'],
      ['Notes', 1, null, 'notes/*.md'],
      ['Design', 0, 'Not needed', null],
      ['Other files', 1, null, null],
    ])
  })

  it('accepts only paths that the workflow will find', () => {
    expect(exampleFor('notes/**/*.md')).toBe('notes/name.md')
    expect(newFileProblem('notes/**/*.md', 'notes/a.md', [])).toBeNull()
    expect(newFileProblem('notes/**/*.md', 'notes/deep/er/a.md', [])).toBeNull()
    expect(newFileProblem('notes/*.md', 'notes/deep/a.md', [])).toMatch(/expects/)
    expect(newFileProblem('notes/*.md', 'notesXa.md', [])).toMatch(/expects/)
    expect(newFileProblem('notes/*.md', 'notes/a.md', ['notes/a.md'])).toMatch(/exists/)
    expect(newFileProblem('*.{md,txt}', 'a.md', [])).toBeNull()
    for (const path of ['', '../a.md', 'notes//a.md', '/notes/a.md', 'notes/.a.md', 'notes/a.md ', 'C:a.md']) {
      expect(newFileProblem('notes/*.md', path, []), path).toMatch(/inside the change/)
    }
  })

  it('names a capability, also in a subfolder', () => {
    expect(capabilityProblem('identity/keys', ['login'])).toBeNull()
    expect(capabilityProblem('login', ['login'])).toMatch(/already/)
    for (const id of ['', 'Login', 'a//b', '/a', 'a/', '../a', 'a b']) expect(capabilityProblem(id, []), id).toMatch(/lower case/)
  })

  it('leaves the purpose out for a spec that exists', () => {
    const template = '## Purpose\n\n<!-- why -->\n\n## ADDED Requirements\n\n### Requirement: x\n'
    expect(deltaTemplate(template, true)).toBe(template)
    expect(deltaTemplate(template, false)).toBe('## ADDED Requirements\n\n### Requirement: x\n')
    expect(deltaTemplate('# Delta\n', false)).toBe('# Delta\n')
  })
})
