import { describe, expect, it } from 'vitest'
import { ENVIRONMENTS } from './facts'
import { issuePrompt, openAction, projectPrompt, readEnvironmentIds } from './open'
import type { EnvironmentId } from './types'

const PROJECT = '/work/app'
const actions = (id: EnvironmentId, assignee?: string | null, project = PROJECT, issue?: string) =>
  ENVIRONMENTS.find(environment => environment.id === id)!.products.map(product =>
    openAction(product, { project, prompt: 'Hello', repository: 'acme/app', assignee, issue }))

describe('the prompt for an issue', () => {
  it('has the ID and the title, and nothing else from the issue', () => {
    const issue = { id: 'h-1.2', title: 'Fix the berth', description: 'SECRET' }
    expect(issuePrompt(issue)).toBe(
      'Please look at Beads issue h-1.2. Its title is: "Fix the berth"\n\nRead the issue first, with BeadSpec+’s tools or with: bd show h-1.2',
    )
  })

  it('shows everything it contains: no hidden characters or line breaks from the title', () => {
    const title = 'A\u200Bb\u202E c\r\n\u{E0041}\u0007d\u2028e'
    expect(issuePrompt({ id: 'h-1', title }).split('\n')[0]).toBe('Please look at Beads issue h-1. Its title is: "A b c d e"')
  })

  it('stays short, whatever the title', () => {
    expect(issuePrompt({ id: 'h-1', title: '🚢'.repeat(9000) }).length).toBeLessThan(1000)
    expect(projectPrompt().length).toBeLessThan(1000)
  })
})

describe('what BeadSpec+ offers to open', () => {
  it('uses only the ways that the docs or source of a tool have', () => {
    expect(actions('t3code')).toEqual([
      { app: 't3code', label: 'Open a draft', request: { kind: 'draft', prompt: 'Hello', repository: 'acme/app' } },
    ])
    const folder = { label: 'Open the folder', request: { kind: 'folder', path: PROJECT } }
    expect(actions('paseo')).toEqual([{ app: 'paseo', ...folder }])
    expect(actions('herdr')).toEqual([{ app: 'herdr_terminal', ...folder }, { app: 'herdr_desktop', ...folder }])
    expect(actions('rex')).toEqual([{ app: 'rex', ...folder }])
    expect(actions('orca')).toEqual([{ app: 'orca', ...folder }])
    expect(actions('paradev')).toEqual([null])
    expect(actions('openchamber')).toEqual([null])
  })

  it('opens a session in OpenChamber only for an assignee that is one', () => {
    expect(actions('openchamber', 'opencode:ses_4f2A')).toEqual([
      { app: 'openchamber', label: 'Open the session', request: { kind: 'session', id: 'ses_4f2A' } },
    ])
    for (const assignee of [null, 'me', 'ses_4f2A', 'opencode:', 'opencode:ses_', 'opencode:ses_a/b', 'xopencode:ses_a', 'opencode:ses_a b']) {
      expect(actions('openchamber', assignee)).toEqual([null])
    }
  })

  it('makes a worktree in Orca for an issue, and sends no prompt with it', () => {
    expect(actions('orca', null, PROJECT, 'h-1.2')).toEqual([
      { app: 'orca', label: 'Create a worktree', request: { kind: 'worktree', path: PROJECT, issue: 'h-1.2' } },
    ])
    expect(actions('paseo', null, PROJECT, 'h-1.2')[0]?.request.kind).toBe('folder')
  })

  it.each(['ssh://build/srv/app', '\\\\wsl.localhost\\Ubuntu\\home\\dev\\app', 'wsl://Ubuntu/home/dev/app'])(
    'opens no folder of another computer: %s', project => {
      expect(actions('paseo', null, project)).toEqual([null])
      expect(actions('orca', null, project)).toEqual([null])
      expect(actions('orca', null, project, 'h-1')).toEqual([null])
      expect(actions('t3code', null, project)[0]?.request.kind).toBe('draft')
    })
})

it('ignores unknown names in saved settings', () => {
  expect(readEnvironmentIds(['rex', 'zed', 3, 'rex', 't3code'])).toEqual(['t3code', 'rex'])
  expect(readEnvironmentIds(undefined)).toEqual([])
  expect(readEnvironmentIds('rex')).toEqual([])
})
