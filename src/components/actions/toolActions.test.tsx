// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ActionOutcome, ActionQuestion, ActionRequest, ActionUndoOutcome, UndoInfo } from '../../bindings'
import { HARBOR, PROJECT, click, closeApp, find, press, renderApp, row, settle, text, type, type AppOptions } from '../../test/app'
import { changeableIssues } from '../../test/issues'

afterEach(closeApp)

const A = 'harbor-tzl'
const B = 'harbor-yrh'
const titleOf = (id: string) => HARBOR.tasks.find(task => task.id === id)!.title

const dialog = () => document.querySelector<HTMLElement>('[role=dialog][data-state=open]')
const menuItem = (name: string | RegExp) => find('[role^=menuitem]', name)
const menuText = () => document.querySelector('[role=menu]')!.textContent!
const undoKey = () => press({ key: 'z', code: 'KeyZ', ctrlKey: true }, document.body)

const question = (more: Partial<ActionQuestion> = {}): ActionQuestion => ({
  token: '7', title: 'Delete 2 issues?', details: ['You can undo this until one of these issues changes again.'],
  issues: [[A, 'One'], [B, 'Two']], command: `bd delete ${A} ${B} --force`, confirm: 'Delete', has_undo: true, ...more,
})
const done = (message: string, undo: string | null = '1-1'): ActionOutcome => ({ kind: 'done', message, undo, error: null })

interface Answers {
  run?: (request: ActionRequest, token: string | null) => ActionOutcome
  undo?: (entry: string, token: string | null) => ActionUndoOutcome | Promise<ActionUndoOutcome>
  saved?: UndoInfo[]
}

async function start({ run = () => done('Done.'), undo = () => ({ kind: 'undone', title: 'Done.', different: [] }), saved = [] }: Answers = {}, options: AppOptions = {}) {
  const issues = changeableIssues()
  const app = await renderApp({
    ...options,
    handlers: {
      ...issues.handlers,
      run_action: ({ request, token }) => run(request as ActionRequest, token as string | null),
      undo_action: ({ entry, token }) => undo(String(entry), token as string | null),
      list_undo: () => saved,
      ...options.handlers,
    },
  })
  const sent = (command: string) => app.calls.filter(call => call.command === command).map(call => call.args)
  return { ...app, issues, sent }
}

async function openMenu(id: string) {
  await act(async () => { row(id).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
  await settle()
}

describe('the menu of an issue', () => {
  it('has Delete last, and the ways to link an issue on a page of their own', async () => {
    await start()
    await openMenu(B)
    const items = [...document.querySelectorAll('[role^=menuitem]')].map(item => item.textContent)
    expect(items[items.length - 1]).toBe('Delete')
    expect(menuText()).not.toContain('Duplicate of…')
    await click(menuItem('Connect to another issue'))
    expect(menuText()).toContain('Duplicate of…')
    expect(menuText()).toContain('Replaced by…')
    expect(menuText()).toContain('Related to…')
  })

  it('says why a closed issue cannot be a duplicate', async () => {
    const { issues } = await start()
    await click(row(B))
    await act(async () => { issues.set(B, { status: 'closed' }) })
    const { findAction, offer } = await import('../../lib/actions/registry')
    const context = { issues: [issues.get(B)], modules: {}, audience: 'developer' } as unknown as Parameters<typeof offer>[1]
    expect(offer(findAction('beads.duplicate'), context)?.reason).toBe('Already closed.')
    expect(offer(findAction('beads.relate'), context)?.reason).toBeNull()
  })
})

describe('an action that can be undone', () => {
  it('runs at once, and the message takes it back', async () => {
    const { sent } = await start({ run: () => done(`${B} deleted.`), undo: () => ({ kind: 'undone', title: `${B} deleted.`, different: [] }) })
    await openMenu(B)
    await click(menuItem('Delete'))
    await settle()
    expect(sent('run_action')).toEqual([{ projectPath: PROJECT, request: { action: 'beads.delete', issues: [B], values: {} }, token: null }])
    expect(dialog()).toBeNull()
    expect(text()).toContain(`${B} deleted.`)
    await click(find('button', 'Undo'))
    await settle()
    expect(sent('undo_action')).toEqual([{ projectPath: PROJECT, entry: '1-1', token: null }])
    expect(text()).toContain(`Undone: ${B} deleted.`)
  })

  it('names the issues that stand in the way of the undo', async () => {
    await start({ undo: () => ({ kind: 'changed_since', title: `${B} deleted.`, issues: [A] }) })
    await openMenu(B)
    await click(menuItem('Delete'))
    await settle()
    await click(find('button', 'Undo'))
    await settle()
    expect(text()).toContain(`Not undone: ${B} deleted. ${A} changed since then.`)
  })

  it('can try an undo again that failed', async () => {
    let tries = 0
    await start({ undo: () => { if (++tries === 1) throw 'database is locked'; return { kind: 'undone', title: 'Done.', different: [] } } })
    await openMenu(B)
    await click(menuItem('Delete'))
    await settle()
    await click(find('button', 'Undo'))
    await settle()
    expect(text()).toContain('Could not undo: database is locked')
    await click(find('button', 'Undo'))
    await settle()
    expect(text()).toContain('Undone: Done.')
  })

  it('shows what went wrong', async () => {
    await start({ run: () => { throw 'database is locked' } })
    await openMenu(B)
    await click(menuItem('Delete'))
    await settle()
    expect(text()).toContain('database is locked')
  })
})

describe('a question of the backend', () => {
  it('starts on Cancel, shows the command, and answers with the token', async () => {
    const { sent } = await start({ run: (_request, token) => (token === '7' ? done('2 issues deleted.') : { kind: 'asks', question: question() }) })
    for (const id of [A, B]) await click(row(id), { ctrlKey: true })
    await openMenu(A)
    await click(menuItem('Delete'))
    await settle()
    expect(dialog()!.textContent).toContain('Delete 2 issues?')
    expect(dialog()!.textContent).toContain(`bd delete ${A} ${B} --force`)
    expect(document.activeElement?.textContent).toBe('Cancel')
    await click(find('button', 'Delete', dialog()!))
    await settle()
    expect(sent('run_action').map(({ token }) => token)).toEqual([null, '7'])
    expect(text()).toContain('2 issues deleted.')
  })

  it('changes nothing after Cancel', async () => {
    const { sent } = await start({ run: () => ({ kind: 'asks', question: question({ has_undo: false }) }) })
    await openMenu(B)
    await click(menuItem('Delete'))
    await settle()
    await click(find('button', 'Cancel', dialog()!))
    expect(dialog()).toBeNull()
    expect(sent('run_action')).toHaveLength(1)
  })
})

describe('an action that needs another issue', () => {
  it('is filled in and sent with the keyboard alone', async () => {
    const { sent } = await start({ run: () => done('Closed.') })
    await openMenu(B)
    await click(menuItem('Connect to another issue'))
    await click(menuItem('Duplicate of…'))
    await settle()
    const field = dialog()!.querySelector('input')!
    expect(document.activeElement).toBe(field)
    await type(field, titleOf(A).slice(0, 12))
    await settle()
    const options = [...dialog()!.querySelectorAll('[role=option]')].map(option => option.textContent)
    expect(options.some(option => option!.startsWith(A))).toBe(true)
    expect(options.some(option => option!.startsWith(B))).toBe(false)
    await press({ key: 'Enter' }, field)
    expect(sent('run_action')).toHaveLength(0)
    await press({ key: 'Enter' }, field)
    await settle()
    expect(sent('run_action')[0].request).toEqual({ action: 'beads.duplicate', issues: [B], values: { other: A } })
    expect(dialog()).toBeNull()
    expect(text()).toContain('Closed.')
  })

  it('keeps what was entered when it is refused', async () => {
    await start({ run: () => { throw `${B} is not there` } })
    await openMenu(B)
    await click(menuItem('Add a note…'))
    await settle()
    const field = dialog()!.querySelector('textarea')!
    await type(field, 'Ask the harbour master')
    await click(find('button', 'Add note', dialog()!))
    await settle()
    expect(dialog()!.querySelector('[role=alert]')!.textContent).toBe(`${B} is not there`)
    expect(field.value).toBe('Ask the harbour master')
  })
})

describe('Ctrl+Z', () => {
  it('takes back whichever change was last', async () => {
    const saved: UndoInfo[] = []
    const { issues, sent } = await start({ saved, run: () => { saved.unshift({ id: '9-9', title: 'Deleted.', made_at: Date.now() }); return done('Deleted.', '9-9') } })
    await openMenu(A)
    await click(menuItem('Delete'))
    await settle()
    await click(row(B))
    await press({ key: 'p', code: 'KeyP' })
    await click(find('[role=option]', /Backlog/))
    await settle(5)
    expect(issues.get(B).priority).toBe(4)
    await undoKey()
    await settle()
    expect(issues.get(B).priority).toBe(1)
    expect(sent('undo_action')).toHaveLength(0)
    await undoKey()
    await settle()
    expect(sent('undo_action').map(({ entry }) => entry)).toEqual(['9-9'])
  })

  it('goes on to the change before when an action can no longer be undone', async () => {
    const saved: UndoInfo[] = []
    const { issues, sent } = await start({
      saved,
      run: () => { saved.unshift({ id: '8-8', title: 'Deleted.', made_at: Date.now() }); return done('Deleted.', '8-8') },
      undo: () => ({ kind: 'changed_since', title: 'Deleted.', issues: [A] }),
    })
    await click(row(B))
    await press({ key: 'p', code: 'KeyP' })
    await click(find('[role=option]', /Backlog/))
    await settle(5)
    await openMenu(A)
    await click(menuItem('Delete'))
    await settle()
    await undoKey()
    await settle()
    expect(text()).toContain(`Not undone: Deleted. ${A} changed since then.`)
    expect(issues.get(B).priority).toBe(4)
    await undoKey()
    await settle()
    expect(issues.get(B).priority).toBe(1)
    expect(sent('undo_action')).toHaveLength(1)
  })

  it('does not start a second undo while one is under way', async () => {
    let finish = (_outcome: ActionUndoOutcome) => {}
    const { sent } = await start({
      // Made after the app has loaded, which it does here only now.
      saved: [{ id: '7-7', title: 'Deleted.', made_at: Date.now() + 60_000 }],
      undo: () => new Promise(resolve => { finish = resolve }),
    })
    await undoKey()
    await settle()
    await undoKey()
    await settle()
    expect(sent('undo_action')).toHaveLength(1)
    await act(async () => finish({ kind: 'undone', title: 'Deleted.', different: [] }))
    await settle()
    expect(text()).toContain('Undone: Deleted.')
  })

  it('offers an action from before the last start instead of undoing it unseen', async () => {
    const { sent } = await start({ saved: [{ id: '1-1', title: `${B} deleted.`, made_at: Date.now() - 86_400_000 }] })
    await undoKey()
    await settle()
    expect(sent('undo_action')).toHaveLength(0)
    expect(text()).toContain(`${B} deleted.`)
    await click(find('button', 'Undo it'))
    await settle()
    expect(sent('undo_action')).toHaveLength(1)
  })
})
