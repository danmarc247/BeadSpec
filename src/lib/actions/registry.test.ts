import * as icons from '../../components/ui/icons'
import { describe, expect, it, vi } from 'vitest'
import { ALL_VIEWS } from '../../components/layout/viewSelection'
import { SHORTCUTS } from '../shortcuts'
import type { IssueInfo } from '../issueChanges'
import {
  ACTIONS, actionLabel, findAction, hasOptions, levelFor, matchScore, offer, offeredActions,
  type ActionContext, type ActionServices, type ModuleId,
} from './registry'

const issue = (id: string, more: Partial<IssueInfo> = {}): IssueInfo =>
  ({ id, title: `Title ${id}`, status: 'open', priority: 2, assignee: null, labels: [], task_type: 'task', ...more })

const services = (): ActionServices => ({
  apply: vi.fn(), review: vi.fn(), claim: vi.fn(), undo: vi.fn(), startToolAction: vi.fn(), markAllSeen: vi.fn(), openIssue: vi.fn(), editDescription: vi.fn(),
  writeComment: vi.fn(), toggleSelected: vi.fn(), copy: vi.fn(), newIssue: vi.fn(), importCodeScan: vi.fn(), show: vi.fn(), openSettings: vi.fn(),
  openHelp: vi.fn(), showPrompt: vi.fn(), openLearn: vi.fn(), openSample: vi.fn(), openShortcuts: vi.fn(), switchProject: vi.fn(), addProject: vi.fn(), openSetup: vi.fn(), refresh: vi.fn(),
  sendToCity: vi.fn(), createConvoy: vi.fn(),
})

const context = (more: Partial<ActionContext> = {}): ActionContext => ({
  project: { path: '/projects/harbor', name: 'harbor' }, hasBeads: true,
  modules: { openspec: true, gascity: true, git: true, ruflo: true, tracker: true, sessions: true }, audience: 'developer', actor: 'me',
  views: ALL_VIEWS, change: null, issues: [issue('H-1')], fromSelection: false, canUndo: true,
  today: new Date(2026, 11, 23), known: () => ({ assignees: ['ann'], labels: ['dock'] }), services: services(), ...more,
})

describe('the action list', () => {
  it('has one entry per id, name and key', () => {
    const unique = (values: string[]) => expect(values.filter((value, i) => values.indexOf(value) !== i)).toEqual([])
    unique(ACTIONS.map(action => action.id))
    for (const audience of ['manager', 'developer'] as const) unique(ACTIONS.map(action => actionLabel(action, audience)))
    unique(ACTIONS.flatMap(action => action.shortcut ?? []))
  })

  it('offers a prompt only while a change is open', () => {
    const prompt = findAction('change.prompt')
    expect(offer(prompt, context())).toBeNull()
    expect(offer(prompt, context({ change: 'add-berth-reservations' }))).toMatchObject({ reason: null })
    expect(offer(prompt, context({ change: 'add-berth-reservations', modules: { ...context().modules, openspec: false } }))).toBeNull()
  })

  it('gives no single key to an action that has to be confirmed', () => {
    for (const { level, shortcut, id } of ACTIONS) {
      if (level === 'C') expect(shortcut && SHORTCUTS[shortcut].combos.some(combo => !combo.includes('+')), id).toBeFalsy()
    }
  })

  it('says for everything that changes an issue whether it can be undone', () => {
    for (const action of ACTIONS) {
      if (hasOptions(action)) expect(action.undo, action.id).toBe('real')
      if (typeof action.undo === 'object') expect(action.undo.none, action.id).toMatch(/\.$/)
    }
    expect(findAction('issue.comment').undo).toEqual({ none: 'A comment cannot be changed or deleted after sending.' })
  })

  it('shows a change of several issues first', () => {
    expect(levelFor(findAction('issue.priority'), 1)).toBe('A')
    expect(levelFor(findAction('issue.priority'), 2)).toBe('B')
    expect(levelFor(findAction('issue.copyId'), 2)).toBe('A')
  })

  it('leaves out everything of a module that is off', () => {
    const owned = (module: ModuleId) => ACTIONS.filter(action => action.module === module)
    for (const module of ['openspec', 'gascity', 'git', 'ruflo', 'tracker', 'sessions'] as const) {
      expect(owned(module).length, module).toBeGreaterThan(0)
      const offered = offeredActions(context({ modules: { ...context().modules, [module]: false } })).map(({ action }) => action)
      expect(offered.filter(action => action.module === module)).toEqual([])
      expect(offered.length).toBe(offeredActions(context()).length - owned(module).filter(action => offer(action, context())).length)
    }
  })

  it('reaches every view, and only those on offer', () => {
    for (const { id } of ALL_VIEWS) {
      const ctx = context()
      const action = findAction(`view.${id}`)
      if (hasOptions(action)) throw new Error('a view needs no value')
      action.run(ctx)
      expect(ctx.services.show).toHaveBeenCalledWith(expect.objectContaining({ view: id }))
    }
    const few = offeredActions(context({ views: ALL_VIEWS.filter(view => view.id === 'progress') }), 'view')
    expect(few.map(({ action }) => action.id)).toEqual(['view.progress'])
  })

  it('offers nothing about issues without one, and nothing of Beads without Beads', () => {
    const without = offeredActions(context({ issues: [], hasBeads: false })).map(({ action }) => action.id)
    expect(without.filter(id => id.startsWith('issue.') || id === 'create.issue' || id === 'app.undo')).toEqual([])
  })

  it('limits browser shortcuts to the editor grant and a single issue', () => {
    const reader = context({ isViewOnly: true })
    const editor = { ...reader, webEditor: true }
    const many = { ...editor, issues: [issue('H-1'), issue('H-2')] }
    for (const id of ['create.issue', 'issue.priority', 'issue.assign', 'issue.addLabel', 'issue.status', 'issue.close']) {
      const action = findAction(id)
      expect(offer(action, reader)?.reason, id).toBeTruthy()
      expect(offer(action, editor)?.reason, id).toBeNull()
      if (id !== 'create.issue') expect(offer(action, many)?.reason, id).toBeTruthy()
    }
    for (const id of ['issue.claim', 'issue.putOff', 'app.undo', 'create.codeScan']) {
      expect(offer(findAction(id), editor)?.reason, id).toBeTruthy()
    }
  })

  it('gives the reason when an action has to wait', () => {
    const reason = (id: string, more: Partial<ActionContext>) => offer(findAction(id), context(more))?.reason
    expect(reason('issue.close', { issues: [issue('H-1', { status: 'closed' })] })).toBe('Already closed.')
    expect(reason('issue.claim', { issues: [issue('H-1', { assignee: 'ann' })] })).toBe('ann already has it.')
    expect(reason('issue.removeLabel', {})).toBe('There are no labels to remove.')
    expect(reason('app.undo', { canUndo: false })).toMatch(/Nothing was changed/)
    expect(reason('create.issue', { project: null })).toBe('Open a project first.')
    expect(reason('issue.priority', {})).toBeNull()
  })
})

describe('choices', () => {
  const choices = (id: string, more: Partial<ActionContext> = {}) => {
    const action = findAction(id)
    if (!hasOptions(action)) throw new Error(`${id} has no choices`)
    return { action, ctx: context(more), options: action.options(context(more)) }
  }

  it('marks what every issue already has', () => {
    const { options } = choices('issue.priority', { issues: [issue('H-1', { priority: 1 }), issue('H-2', { priority: 1 })] })
    expect(options.filter(option => option.current).map(option => option.id)).toEqual(['P1'])
  })

  it('closes with the command that looks at blockers', () => {
    expect(choices('issue.status').options.find(option => option.id === 'closed')?.change).toMatchObject({ kind: 'close', force: false })
  })

  it('offers hours, days after today, and a Monday that is not today', () => {
    const until = (today: Date) => choices('issue.putOff', { today }).options.map(({ change }) => change.kind === 'put_off' && change.until)
    const evening = new Date(2026, 11, 23, 22, 15)
    expect(until(evening).slice(0, 2)).toEqual([new Date(2026, 11, 23, 23, 15), new Date(2026, 11, 24, 2, 15)].map(date => date.toISOString()))
    expect(until(evening).slice(2)).toEqual(['2026-12-24', '2026-12-28', '2027-01-06', '2027-01-22'])
    expect(until(new Date(2026, 11, 28))[3]).toBe('2027-01-04')
  })

  it('reads typed values and says what is wrong with them', () => {
    const { action, ctx } = choices('issue.putOff')
    expect(action.typed!.parse('2027-01-31', ctx)).toMatchObject({ change: { kind: 'put_off', until: '2027-01-31' } })
    expect(action.typed!.parse('2027-02-31', ctx)).toBe('Enter a date as year-month-day')
    expect(action.typed!.parse('2026-12-23', ctx)).toBe('Choose a day after today')
    const label = choices('issue.addLabel')
    expect(label.action.typed!.parse(' $(rm -rf /) ', label.ctx)).toMatchObject({ change: { kind: 'add_label', label: '$(rm -rf /)' } })
    expect(label.action.typed!.parse(' ', label.ctx)).toBe('Enter a label')
  })
})

it('finds actions by the start of any word, label first', () => {
  expect(matchScore('focus view', 'Focus view: issues assigned to me')).toBeGreaterThan(0)
  expect(matchScore('snooze', 'Defer until', 'defer snooze later')).toBeGreaterThan(0)
  expect(matchScore('pri', 'Set priority')).toBeGreaterThan(matchScore('pri', 'Other', 'priority'))
  expect(matchScore('xyz', 'Set priority', 'urgent')).toBe(0)
})

it('has a picture for every action', () => {
  expect(ACTIONS.filter(({ icon }) => icon && !(icon in icons)).map(({ id }) => id)).toEqual([])
})
