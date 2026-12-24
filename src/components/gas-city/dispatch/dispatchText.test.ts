import { describe, expect, it } from 'vitest'
import type { DispatchIssue, DispatchTarget, DispatchTargets } from '../../../bindings'
import { capacityText, chosenAtFirst, dispatchCommands, pausedText, permissionText, waitsText } from './dispatchText'

const issue = (id: string, more: Partial<DispatchIssue> = {}): DispatchIssue => ({
  id, title: id, status: 'open', issue_type: 'task', priority: 2, assignee: null, state: 'ready', reason: null, waits_for: [], sent_to: null, ...more,
})
const target = (more: Partial<DispatchTarget> = {}): DispatchTarget => ({
  name: 'web/builder', max: 3, running: 0, busy: 0, suspended: false, provider: 'Claude Code', permission_mode: null, effort: null, unrestricted: false, ...more,
})
const targets = (more: Partial<DispatchTargets> = {}): DispatchTargets => ({
  info: { city_name: 'port', city_path: '/work/port', state: 'running', source: 'api', partial: false, problems: [], needs_details: false },
  rig: 'web', city_suspended: false, rig_suspended: false, targets: [], ...more,
})

describe('texts of a delivery', () => {
  it('chooses what can be taken and was not sent before', () => {
    const chosen = chosenAtFirst([issue('a'), issue('b', { state: 'waits' }), issue('c', { sent_to: 'web/builder' }), issue('d', { state: 'left_out', reason: 'closed' })])
    expect([...chosen]).toEqual(['a', 'b'])
  })

  it('says when an issue waits for one that is not sent', () => {
    const waiting = issue('c', { state: 'waits', waits_for: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] })
    expect(waitsText(waiting, new Set(['a', 'b', 'c']))).toBe('Starts after a, b')
    expect(waitsText(waiting, new Set(['a', 'c']))).toBe('Starts after a, b; not sent now: b')
    expect(waitsText(waiting, new Set(['c']))).toBe('Starts after a, b, not sent now')
  })

  it('names everything that is paused', () => {
    expect(pausedText(targets(), target())).toBeNull()
    expect(pausedText(targets({ rig_suspended: true }), target({ suspended: true })))
      .toBe('The rig web and web/builder are paused. The issues are kept, and work starts after you resume them.')
    expect(pausedText(targets({ city_suspended: true }), target())).toMatch(/^The city port is paused\./)
  })

  it('says how many agents there are and whether they ask', () => {
    expect(capacityText(target())).toBe('Up to 3 agents at a time, none running now')
    expect(capacityText(target({ max: 1, running: 1 }))).toBe('One agent, 1 idle now')
    expect(capacityText(target({ max: null, running: 2, busy: 2 }))).toBe('Several agents, 2 busy now')
    expect(permissionText(target())).toMatch(/does not say/)
    expect(permissionText(target({ permission_mode: 'Bypass permissions', effort: 'Max', unrestricted: true })))
      .toBe('Permission mode: Bypass permissions, effort: Max. It changes files and runs commands without asking.')
  })

  it('writes commands that are safe to paste', () => {
    expect(dispatchCommands('/work/my port', 'web/builder', "Skipper's map $(x)", ['a', 'b'])).toEqual([
      `gc --city '/work/my port' convoy create 'Skipper'\\''s map $(x)' a b`,
      `gc --city '/work/my port' sling web/builder a --no-convoy`,
      `gc --city '/work/my port' sling web/builder b --no-convoy`,
    ])
  })
})
