// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { HARBOR, PROJECT, click, closeApp, find, press, renderApp, row, settle, text, type, type AppOptions } from '../../test/app'
import { changeableIssues, refusal } from '../../test/issues'

afterEach(closeApp)

const A = 'harbor-tzl'
const B = 'harbor-yrh'
const C = 'harbor-hpn'
const GATE = 'harbor-fwj'
const OTHER = '/projects/quay'

const dialog = () => document.querySelector<HTMLElement>('[role=dialog][data-state=open]')
const last = <T,>(items: readonly T[]) => items[items.length - 1]
const inDialog = (name: string | RegExp) => find('button', name, dialog()!)
const menuItem = (name: string | RegExp) => find('[role^=menuitem]', name)
const undoKey = (target?: Element) => press({ key: 'z', code: 'KeyZ', ctrlKey: true }, target)

async function start(options: AppOptions = {}, issues = changeableIssues()) {
  const app = await renderApp({
    ...options,
    handlers: {
      ...issues.handlers,
      connect_project: ({ projectPath }) => ({
        project_path: projectPath, project_id: String(projectPath), name: String(projectPath).split('/').pop(), prefix: 'harbor', compatible: true, schema_message: '',
      }),
      disconnect_project: () => null,
      ...options.handlers,
    },
  })
  const changes = () => app.calls.filter(({ command }) => command === 'change_issues')
  const undos = () => app.calls.filter(({ command }) => command === 'undo_issue_change')
  return { ...app, issues, changes, undos }
}

const tick = async (...ids: string[]) => { for (const id of ids) await click(row(id), { ctrlKey: true }) }

/** Choose a priority for the ticked issues; ends at the preview. */
async function choosePriority(name: RegExp) {
  await click(find('[role=toolbar] button', 'Set priority'))
  await click(menuItem(name))
}

/** What the project switcher does, without its list. */
async function openProject(path: string) {
  const { useProjectStore } = await import('../../hooks/useProject')
  await act(async () => { useProjectStore.getState().setActiveProject(path) })
  await settle()
}

describe('one issue', () => {
  it('changes at once and is taken back with the button in the message', async () => {
    const { issues } = await start()
    await click(row(B))
    await click(find('button', 'Priority: High'))
    await click(find('button', /Backlog$/, document.querySelector('[data-radix-popper-content-wrapper]')!))
    expect(issues.get(B).priority).toBe(4)
    expect(text()).toContain(`${B}: priority is now P4 Backlog`)
    await click(find('button', 'Undo'))
    expect(issues.get(B).priority).toBe(1)
    expect(text()).toContain(`Undone: ${B}.`)
  })

  it('takes the offer to undo away once the keyboard has undone it', async () => {
    await start()
    await click(row(B))
    await click(find('button', 'Priority: High'))
    await click(find('button', /Backlog$/, document.querySelector('[data-radix-popper-content-wrapper]')!))
    await undoKey()
    await settle(30)
    expect(text()).toContain(`Undone: ${B}.`)
    expect(text()).not.toContain('priority is now P4 Backlog')
  })

  it('shows the new value before bd has answered, and the old one again when it fails', async () => {
    let answer = () => {}
    const waiting = new Promise<void>(resolve => { answer = resolve })
    await start({ handlers: { change_issues: async () => { await waiting; throw 'database is locked' } } })
    await click(row(B), { button: 0 })
    await act(async () => { row(B).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
    await click(menuItem(/^Set priority/))
    await click(menuItem(/Backlog/))
    expect(row(B).querySelector('[aria-label="Priority 4, backlog"]')).not.toBeNull()
    answer()
    await settle()
    expect(row(B).querySelector('[aria-label="Priority 1, high"]')).not.toBeNull()
    expect(text()).toContain(`Could not change ${B}: database is locked`)
  })

  it('goes back step by step with Ctrl+Z, and leaves the key to text fields', async () => {
    const { issues, undos } = await start()
    await click(row(B))
    for (const name of [/Low/, /Backlog/]) {
      await press({ key: 'p', code: 'KeyP' })
      await click(find('[role=option]', name))
      await settle(5)
    }
    expect(issues.get(B).priority).toBe(4)

    const search = document.querySelector<HTMLInputElement>('#filter-search')!
    search.focus()
    expect(await undoKey(search)).toBe(false)
    expect(undos()).toHaveLength(0)
    search.blur()

    await undoKey(document.body)
    expect(issues.get(B).priority).toBe(3)
    await undoKey(document.body)
    expect(issues.get(B).priority).toBe(1)
    await undoKey(document.body)
    expect(text()).toMatch(/Nothing (to undo|was changed)/)
    expect(undos()).toHaveLength(2)
  })

  it('does not take back what somebody changed since', async () => {
    const { issues } = await start()
    await click(row(B))
    await press({ key: 'p', code: 'KeyP' })
    await click(find('[role=option]', /Low/))
    await settle(5)
    issues.set(B, { priority: 0 })
    await undoKey(document.body)
    expect(issues.get(B).priority).toBe(0)
    expect(text()).toContain(`Not undone: ${B} changed again since then.`)
  })

  it('asks before it closes a gate, with the focus on Cancel and no undo', async () => {
    const { issues, changes } = await start({}, changeableIssues([...HARBOR.tasks.filter(task => task.id !== GATE), { ...HARBOR.tasks.find(task => task.id === GATE)!, is_system: false }]))
    await click(row(GATE))
    await press({ key: ' ', code: 'Space' })
    await click(find('button', 'Closed', find('[role=group]', 'Change status')))
    expect(changes()).toHaveLength(0)
    expect(dialog()!.textContent).toContain('Closing a gate cannot be undone')
    expect(document.activeElement?.textContent).toBe('Cancel')
    await click(inDialog('Close 1 issue'))
    expect(issues.get(GATE).status).toBe('closed')
    expect(document.querySelectorAll('[role=status] button')).toHaveLength(1)
    await undoKey(document.body)
    expect(issues.get(GATE).status).toBe('closed')
  })

  it('says before sending that a comment stays', async () => {
    await start()
    await click(row(B))
    expect(text()).toContain('A comment cannot be changed or deleted after sending.')
  })
})

describe('several issues', () => {
  it('shows how many change and which, and changes nothing before that', async () => {
    const { issues, changes } = await start()
    await tick(A, B, C)
    expect(find('[role=toolbar]', /selected issues/).textContent).toContain('3 selected')
    await choosePriority(/High/)
    expect(dialog()!.textContent).toContain('1 issue will change. 2 are like that already.')
    expect(dialog()!.textContent).toContain('Now P2 Medium')
    expect(dialog()!.textContent).toContain('Project harbor')
    await click(inDialog('Cancel'))
    expect(changes()).toHaveLength(0)

    await choosePriority(/High/)
    await click(inDialog('Change 1 issue'))
    expect(issues.get(C).priority).toBe(1)
    expect(dialog()).toBeNull()
    expect(text()).not.toMatch(/\d selected/)
  })

  it('keeps what failed selected, says why, and retries only that', async () => {
    const issues = changeableIssues()
    issues.refuse.set(B, { kind: 'failed', error: 'database is locked', refusal: null })
    const { changes } = await start({}, issues)
    await tick(A, B, C)
    await choosePriority(/Backlog/)
    await click(inDialog('Change 3 issues'))
    expect(dialog()!.textContent).toContain('2 changed')
    expect(dialog()!.textContent).toContain('1 not changed')
    expect(find('li', new RegExp(B), dialog()!).textContent).toContain('database is locked')
    expect(find('[role=toolbar]', /selected issues/).textContent).toContain('1 selected')

    issues.refuse.clear()
    await click(inDialog('Retry 1'))
    await click(inDialog('Change 1 issue'))
    expect(last(changes()).args.issues).toMatchObject([{ id: B }])
    expect([A, B, C].map(id => issues.get(id).priority)).toEqual([4, 4, 4])
    expect(document.querySelector('[role=toolbar][aria-label^="Actions for the selected"]')).toBeNull()
  })

  it('takes back only what it changed', async () => {
    const issues = changeableIssues()
    issues.refuse.set(B, { kind: 'failed', error: 'database is locked', refusal: null })
    const { undos } = await start({}, issues)
    await tick(A, B, C)
    await choosePriority(/Backlog/)
    await click(inDialog('Change 3 issues'))
    await click(inDialog('Undo 2 issues'))
    expect(undos()).toHaveLength(2)
    expect([A, B, C].map(id => issues.get(id).priority)).toEqual([1, 1, 2])
  })

  it('leaves an issue alone that changed in the meantime, and shows what it is now', async () => {
    const { issues } = await start()
    await tick(A, C)
    await choosePriority(/Backlog/)
    issues.set(C, { status: 'in_progress', assignee: 'rosa' })
    await click(inDialog('Change 2 issues'))
    expect(find('li', new RegExp(C), dialog()!).textContent).toContain('Changed by somebody else in the meantime: In Progress, P2 Medium, assigned to rosa.')
    expect(issues.get(C).priority).toBe(2)
  })

  it('closes with a reason, and asks again before it closes what is blocked', async () => {
    const issues = changeableIssues()
    issues.refuse.set(B, refusal({ blockers: ['harbor-0ws'], open_children: [C] }))
    const { changes } = await start({}, issues)
    await tick(B, C)
    await click(find('[role=toolbar] button', 'More'))
    await click(menuItem(/^Close with a reason/))
    await type(find('input', '', dialog()!) as HTMLInputElement, 'Moved to the new plan')
    await click(inDialog('Close 2 issues'))
    expect(changes()[0].args.change).toEqual({ kind: 'close', reason: 'Moved to the new plan', force: false })
    expect(find('li', new RegExp(B), dialog()!).textContent).toContain(`Blocked by harbor-0ws. 1 open child issue: ${C}.`)
    await click(inDialog(/^Close it anyway/))
    expect(document.activeElement?.textContent).toBe('Cancel')
    expect(issues.get(B).status).toBe('open')
    await click(inDialog('Close anyway'))
    expect(last(changes()).args.change).toEqual({ kind: 'close', reason: 'Moved to the new plan', force: true })
    expect(issues.get(B).status).toBe('closed')
  })

  it('stops after the group under way', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...HARBOR.tasks[0], id: `h-${i}`, title: `Issue ${i}`, status: 'open', priority: 2 }))
    const issues = changeableIssues(many)
    let answer = () => {}
    const { changes } = await start({
      handlers: { change_issues: async args => { await new Promise<void>(resolve => { answer = resolve }); return issues.handlers.change_issues(args) } },
    }, issues)
    await click(row('h-0'), { ctrlKey: true })
    await press({ key: 'a', code: 'KeyA', ctrlKey: true }, focusRow('h-0'))
    await choosePriority(/Backlog/)
    await click(inDialog('Change 12 issues'))
    expect(find('[role=progressbar]', 'Changing issues').getAttribute('aria-valuemax')).toBe('12')
    await press({ key: 'Escape', code: 'Escape' })
    expect(dialog()).not.toBeNull()
    expect(document.activeElement?.textContent).toBe('Stop')
    await click(inDialog('Stop'))
    await act(async () => { answer() })
    await settle()
    expect(changes()).toHaveLength(1)
    expect(dialog()!.textContent).toContain('5 changed')
    expect(dialog()!.textContent).toContain('7 not started')
    expect(inDialog('Retry 7')).toBeTruthy()
  })

  it('handles 1,000 selected issues without rendering them all', async () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({ ...HARBOR.tasks[0], id: `h-${i}`, title: `Issue ${i}`, status: 'open', priority: 2 }))
    const { issues, changes } = await start({}, changeableIssues(many))
    await press({ key: 'a', code: 'KeyA', ctrlKey: true }, focusRow('h-0'))
    expect(find('[role=toolbar]', /selected issues/).textContent).toContain('1,000 selected')
    await choosePriority(/Backlog/)
    expect(dialog()!.textContent).toContain('1,000 issues will change.')
    expect(dialog()!.textContent).toContain('and 950 more')
    expect(dialog()!.querySelectorAll('li')).toHaveLength(50)
    await click(inDialog('Change 1,000 issues'))
    for (let i = 0; i < 50 && dialog(); i++) await settle(5)
    expect(changes()).toHaveLength(200)
    expect(many.every(({ id }) => issues.get(id).priority === 4)).toBe(true)
  })
})

/** The keys of the list work while it has the focus. */
function focusRow(id: string): HTMLElement {
  act(() => row(id).focus())
  return row(id)
}

describe('switching project', () => {
  it('goes on in the project where it was started, and offers no undo in the other one', async () => {
    const issues = changeableIssues()
    let answer = () => {}
    const { changes, undos } = await start({
      handlers: { change_issues: async args => { await new Promise<void>(resolve => { answer = resolve }); return issues.handlers.change_issues(args) } },
    }, issues)
    await tick(A, C)
    await choosePriority(/Backlog/)
    await click(inDialog('Change 2 issues'))
    await openProject(OTHER)
    await act(async () => { answer() })
    await settle()
    expect(changes().every(({ args }) => args.projectPath === PROJECT)).toBe(true)
    expect(issues.get(A).priority).toBe(4)

    await undoKey(document.body)
    expect(undos()).toHaveLength(0)
    expect(text()).toContain('That change was made in harbor. Open that project to undo it.')
    await openProject(PROJECT)
    await undoKey(document.body)
    expect(undos().every(({ args }) => args.projectPath === PROJECT)).toBe(true)
    expect(issues.get(A).priority).toBe(1)
  })

  it('drops a change that was not confirmed yet, and the selection', async () => {
    const { changes } = await start()
    await tick(A, C)
    await choosePriority(/Backlog/)
    await openProject(OTHER)
    expect(dialog()).toBeNull()
    expect(text()).not.toContain('2 selected')
    expect(changes()).toHaveLength(0)
  })
})

describe('the menu of a row', () => {
  const rightClick = async (id: string) => {
    await act(async () => { row(id).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })) })
    await settle()
  }

  it('is about that row, or about all ticked rows when it is one of them', async () => {
    await start()
    await tick(A, B)
    await rightClick(C)
    expect(find('[role=menu]', `Actions for ${C}`)).toBeTruthy()
    await press({ key: 'Escape', code: 'Escape' })
    await rightClick(A)
    expect(find('[role=menu]', 'Actions for 2 issues')).toBeTruthy()
  })

  it('works with the keyboard alone, from the row and back to it', async () => {
    const { issues } = await start()
    focusRow(B)
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: '.', code: 'Period' }, row(B))
    const menu = document.querySelector<HTMLElement>('[role=menu]')!
    const id = /Actions for (.*)/.exec(menu.getAttribute('aria-label')!)![1]
    expect(menu.contains(document.activeElement)).toBe(true)
    await press({ key: 's', code: 'KeyS' })
    expect(document.activeElement?.textContent).toMatch(/^Set status/)
    await press({ key: 'ArrowRight', code: 'ArrowRight' })
    expect(document.querySelectorAll('[role=menuitemradio][aria-checked=true]')).toHaveLength(1)
    await press({ key: 'b', code: 'KeyB' })
    await click(document.activeElement!)
    expect(issues.get(id).status).toBe('blocked')
    expect(document.querySelector('[role=menu]')).toBeNull()
  })

  it('says why an entry cannot be used', async () => {
    const { changes } = await start()
    await rightClick('harbor-a8e')
    expect(menuItem(/^Remove a label/).textContent).toContain('There are no labels to remove.')
    expect(menuItem(/^Remove a label/).getAttribute('aria-disabled')).toBe('true')
    await click(menuItem(/^Remove a label/))
    expect(changes()).toHaveLength(0)
  })
})
