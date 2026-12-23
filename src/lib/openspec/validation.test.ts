import { describe, expect, it } from 'vitest'
import all from '../../../src-tauri/tests/fixtures/openspec/validate-all.json'
import { readChange } from './review'
import { explainIssue, explainItem, generalIssues, issuesFor } from './validation'

const issue = (message: string, level = 'ERROR', path = 'auth/spec.md', line: number | null = null) => ({ level, path, line, message })

describe('explainIssue', () => {
  it('has plain words for every recorded finding', () => {
    for (const item of all.itemFindings) {
      for (const recorded of item.issues) {
        const explained = explainIssue({ line: null, ...recorded })
        expect(explained.original, recorded.message).toBe(recorded.message)
        expect(explained.text.length).toBeLessThan(260)
      }
    }
  })

  it('names the requirement and the dropped examples', () => {
    expect(explainIssue(issue('MODIFIED "Log in" omits scenario(s) the current spec still has: "Wrong password", "v2. Locked". The modified block has 3 scenarios; the current spec has 2 scenarios.'))).toMatchObject({
      requirement: 'Log in', capability: 'auth',
      text: expect.stringContaining('would drop them: “Wrong password”, “v2. Locked”. Copy'),
    })
  })

  it('treats what blocks archiving as a warning, although the CLI says INFO', () => {
    const explained = explainIssue(issue('Archive would refuse this delta: auth MODIFIED failed for header "### Requirement: Log in" - not found', 'INFO'))
    expect(explained).toMatchObject({ level: 'warning', requirement: 'Log in' })
  })

  it('passes unknown messages through', () => {
    expect(explainIssue(issue('ADDED "Log in" has a new kind of problem', 'WARNING'))).toMatchObject({
      text: 'ADDED "Log in" has a new kind of problem', original: null, requirement: 'Log in', level: 'warning',
    })
  })
})

describe('placing issues', () => {
  const change = readChange({
    change: 'x', is_archived: false, documents: [],
    capabilities: [{
      id: 'auth', main: null,
      delta: { path: 'p', hash: 'h', text: '## ADDED Requirements\n\n### Requirement: Log in\nText.\n\n### Requirement: Log out\nText SHALL.\n' },
    }],
  })
  const issues = explainItem({ id: 'x', kind: 'change', valid: false, issues: [
    issue('Something at a line', 'INFO', 'auth/spec.md', 7),
    issue('ADDED "Log in" must include at least one scenario'),
    issue('Change must have at least one delta. No deltas found.', 'ERROR', 'file'),
  ] })

  it('finds the requirement by name or line and keeps the rest', () => {
    const [login, logout] = change.requirements
    expect(issuesFor(login, issues).map(i => i.level)).toEqual(['error'])
    expect(issuesFor(logout, issues).map(i => i.text)).toEqual(['Something at a line'])
    expect(generalIssues(change.capabilities, issues)).toHaveLength(1)
  })
})
