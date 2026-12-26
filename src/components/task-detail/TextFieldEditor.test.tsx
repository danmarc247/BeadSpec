// @vitest-environment jsdom
import { QueryClient, useQuery } from '@tanstack/react-query'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChangeResult, IssueChange, IssueState, SeenIssue, TaskDetail } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { draftKey, editDraft, getDraft, saveDraft, SAVED_NOTE_MS, startDraft, useFieldDrafts } from '../../stores/fieldDrafts'
import { detailOf, HARBOR } from '../../test/app'
import { blur, button, cleanupApps, click, findButton, mockCommands, press, renderApp, settle, textarea, type } from '../../test/renderApp'
import { useProjectStore } from '../../hooks/useProject'
import { useToastStore } from '../../stores/toasts'
import { TextFieldEditor } from './TextFieldEditor'

const PROJECT = '/repo'
const ID = 'demo-app-19c'
const KEY = draftKey(PROJECT, ID)

/** Stands in for Beads: one stored description, reachable only through IPC commands. */
let stored: string | null
const issue = (): TaskDetail => ({ ...detailOf(HARBOR.tasks[0]), id: ID, title: 'Pick an overlap rule', status: 'open', description: stored })
let failWith: string | null
/** While set, a save waits for it, like a slow bd. */
let saveGate: Promise<void> | null
let calls: ReturnType<typeof mockCommands>

/** The panel around the editor, with the query it uses in the app. */
function Panel() {
  const { data } = useQuery<TaskDetail>({
    queryKey: ['task', PROJECT, ID],
    queryFn: () => unwrap(commands.getTask(PROJECT, ID)),
  })
  return data ? <TextFieldEditor task={data} project={PROJECT} field="description" /> : null
}

async function open(description: string | null) {
  stored = description
  const app = await renderApp(<><Panel /><input aria-label="elsewhere" /></>)
  await settle()
  return app
}

async function openForEditing(description: string) {
  const app = await open(description)
  await click(button('Edit'))
  return app
}

const writes = () => calls.filter(call => call.command === 'change_issues')
const status = (host: Element) => host.querySelector('[role="status"]')?.textContent
const other = (host: Element) => host.querySelector('[aria-label="The other version"]')?.textContent
const alertText = (host: Element) => host.querySelector('[role="alert"]')?.textContent ?? ''

/** What a live update does in the app: Beads changed, so the issue is fetched again. */
async function changeElsewhere(client: { invalidateQueries: () => Promise<void> }, description: string) {
  stored = description
  await act(async () => client.invalidateQueries())
  await settle()
}

beforeEach(() => {
  failWith = null
  saveGate = null
  localStorage.clear()
  useProjectStore.setState({ activeProject: PROJECT })
  useFieldDrafts.setState({ drafts: {}, justSaved: null })
  useToastStore.setState({ toasts: [] })
  calls = mockCommands({
    get_task: issue,
    change_issues: async ({ issues, change }): Promise<ChangeResult[]> => {
      if (saveGate) await saveGate
      const [seen] = issues as SeenIssue[]
      const { field, value } = change as Extract<IssueChange, { kind: 'edit' }>
      expect(field).toBe('description')
      const state = (text: string | null): IssueState => ({
        id: ID, issue_type: 'task', status: 'open', priority: 2, assignee: null, labels: [], defer_until: null, close_reason: null,
        revision: null, updated_at: null, value: text,
      })
      const before = state(stored || null)
      if (failWith) return [{ id: ID, outcome: { kind: 'failed', error: failWith, refusal: null } }]
      if ((seen.value || null) !== before.value) return [{ id: ID, outcome: { kind: 'conflict', now: before } }]
      stored = value
      return [{ id: ID, outcome: { kind: 'changed', before, after: state(value) } }]
    },
    undo_issue_change: ({ before }) => {
      const now = before as IssueState
      stored = now.value
      return { kind: 'undone', now }
    },
    lookup_symbols: () => { throw 'gitnexus not found' },
  })
})

afterEach(cleanupApps)

describe('round trip', () => {
  // Every row of the audit table that the rich text editor damaged, plus other text it rewrote.
  it.each([
    ['generics in inline code', '`Option<Task>`'],
    ['placeholders and generics in prose', 'Run bd show <id> then Vec<String> works.'],
    ['generics in a code block', '```rust\nfn f() -> Result<Vec<Task>, String> {}\n```'],
    ['a table', '| Field | Rule |\n|---|---|\n| berth_id | equality |\n| during | overlap |'],
    ['an image', '![img](https://example.com/img.png)'],
    ['a comment', '<!-- note -->'],
    ['HTML', '<details>\n<summary>Log</summary>\n\nline\n</details>\n<script>alert(1)</script>'],
    ['entities and escapes', 'a &lt; b &amp; c \\* not a list \\_'],
    ['its own list and emphasis style', '* one\n+ two\n  1) three\n\n__bold__ _it_\n***\nTitle\n====='],
    ['white space', '\n  lead  \n\n\n\ttabbed\n\n'],
    ['Windows line endings', 'one\r\ntwo\r\n\r\nthree\r\n'],
  ])('keeps %s byte for byte', async (_name, source) => {
    await openForEditing(source)
    const field = textarea()

    // Opening and leaving writes nothing.
    await blur(field)
    expect(writes()).toEqual([])
    expect(stored).toBe(source)

    // Typing at the start adds exactly what was typed.
    await click(button('Edit'))
    await type(textarea(), `X ${textarea().value}`)
    await blur(textarea())
    expect(stored).toBe(`X ${source}`)
    expect(writes()).toHaveLength(1)

    // Deleting it again restores the original.
    await click(button('Edit'))
    await type(textarea(), textarea().value.slice(2))
    await blur(textarea())
    expect(stored).toBe(source)
  })
})

describe('saving', () => {
  it('saves with the keyboard, shows it, and returns focus to Edit', async () => {
    const { host } = await openForEditing('before')
    expect(document.activeElement).toBe(textarea())
    await type(textarea(), 'after')
    expect(status(host)).toBe('Unsaved changes')
    await press(textarea(), 'Enter', { ctrlKey: true })
    expect(stored).toBe('after')
    expect(status(host)).toBe('Saved')
    expect(host.querySelector('.markdown')?.textContent).toBe('after')
    expect(document.activeElement).toBe(button('Edit'))
  })

  it('shows "Saved" for its full time after a second save', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      stored = 'one'
      const client = new QueryClient()
      const saveText = async (text: string) => {
        startDraft(KEY, stored ?? '')
        editDraft(KEY, text)
        const saving = saveDraft(client, PROJECT, issue(), 'description', { close: true })
        await vi.advanceTimersByTimeAsync(1)
        expect((await saving).kind).toBe('saved')
      }
      const noted = () => useFieldDrafts.getState().justSaved === KEY

      await saveText('two')
      await vi.advanceTimersByTimeAsync(SAVED_NOTE_MS - 100)
      await saveText('three')
      await vi.advanceTimersByTimeAsync(SAVED_NOTE_MS - 100)
      expect(noted()).toBe(true)
      await vi.advanceTimersByTimeAsync(100)
      expect(noted()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the draft when a save fails, and saves it on retry', async () => {
    const { host } = await openForEditing('before')
    failWith = 'bd exited 1: database is locked'
    await type(textarea(), 'my long text')
    await blur(textarea())
    expect(textarea().value).toBe('my long text')
    expect(status(host)).toBe('Not saved')
    expect(alertText(host)).toContain('database is locked')
    expect(stored).toBe('before')

    failWith = null
    await click(button('Try again'))
    expect(stored).toBe('my long text')
    expect(host.querySelector('textarea')).toBeNull()
  })

  it('keeps the draft when the editor closes before the save fails', async () => {
    const app = await openForEditing('before')
    failWith = 'connection refused'
    await type(textarea(), 'my long text')
    await app.unmount()
    await settle()
    expect(useToastStore.getState().toasts[0]?.message).toContain(`${ID} was not saved`)

    await renderApp(<Panel />, app.client)
    await settle()
    expect(textarea().value).toBe('my long text')
  })

  it('stores unsaved text so that it survives a restart', async () => {
    await openForEditing('before')
    await type(textarea(), 'half a sentence')
    const persisted = localStorage.getItem('beadspec-description-drafts')
    useFieldDrafts.setState({ drafts: {} })
    localStorage.setItem('beadspec-description-drafts', persisted!)
    await act(async () => { await useFieldDrafts.persist.rehydrate() })
    expect(getDraft(draftKey(PROJECT, ID))).toMatchObject({ text: 'half a sentence', base: 'before', status: 'editing' })
  })

  it('keeps text typed while a save is running', async () => {
    const { host } = await openForEditing('before')
    let finishSave = () => {}
    saveGate = new Promise(resolve => { finishSave = resolve })
    await type(textarea(), 'first')
    await press(textarea(), 's', { ctrlKey: true })
    expect(status(host)).toBe('Saving…')
    await type(textarea(), 'first and more')
    expect(stored).toBe('before')
    saveGate = null
    await act(async () => finishSave())
    await settle()
    expect(stored).toBe('first')
    expect(textarea().value).toBe('first and more')
    await blur(textarea())
    expect(stored).toBe('first and more')
  })
})

describe('changes made elsewhere', () => {
  it('follows them while nothing was typed', async () => {
    const { client } = await openForEditing('before')
    await changeElsewhere(client, 'from bd')
    expect(textarea().value).toBe('from bd')
  })

  it('keeps the draft, does not overwrite, and lets the user decide', async () => {
    const { client, host } = await openForEditing('before')
    await type(textarea(), 'mine')
    await changeElsewhere(client, 'from an agent')
    expect(textarea().value).toBe('mine')
    expect(alertText(host)).toContain('changed elsewhere')
    // The other version is formatted by a part that loads on demand.
    await vi.waitFor(async () => {
      await settle()
      expect(other(host)).toBe('from an agent')
    })

    await blur(textarea())
    expect(writes()).toEqual([])

    await click(button('Use mine'))
    expect(stored).toBe('mine')
  })

  it('takes the other version, and brings the own text back on request', async () => {
    const { client, host } = await openForEditing('before')
    await type(textarea(), 'mine')
    await changeElsewhere(client, 'from an agent')
    await click(button('Use the other version'))
    expect(host.querySelector('textarea')).toBeNull()
    expect(host.querySelector('.markdown')?.textContent).toBe('from an agent')
    expect(writes()).toEqual([])
    await act(async () => useToastStore.getState().toasts[0].undoFn!())
    expect(textarea().value).toBe('mine')
  })

  it('keeps the other version in sight while both are merged', async () => {
    const { client, host } = await openForEditing('before')
    await type(textarea(), 'mine')
    await changeElsewhere(client, 'from an agent')
    await click(button('Merge by hand'))
    expect(alertText(host)).toBe('')
    expect(other(host)).toBe('from an agent')
    await type(textarea(), 'mine, and from an agent')
    // Leaving the field does not end a merge: that takes the button or the key.
    await blur(textarea())
    expect(writes()).toEqual([])
    await click(button('Save'))
    expect(stored).toBe('mine, and from an agent')
    expect(host.querySelector('textarea')).toBeNull()
  })

  it('shows a third version instead of overwriting it at the end of a merge', async () => {
    const { client, host } = await openForEditing('before')
    await type(textarea(), 'mine')
    await changeElsewhere(client, 'second')
    await click(button('Merge by hand'))
    await type(textarea(), 'mine and second')
    await changeElsewhere(client, 'third')
    expect(alertText(host)).toContain('changed elsewhere')
    expect(other(host)).toBe('third')
    expect(textarea().value).toBe('mine and second')
    expect(writes()).toEqual([])
  })

  it('notices a change even when no live update arrived', async () => {
    const { host } = await openForEditing('before')
    await type(textarea(), 'mine')
    stored = 'from an agent'
    // The backend compares the field with what the user saw, and refuses.
    await blur(textarea())
    expect(stored).toBe('from an agent')
    expect(textarea().value).toBe('mine')
    expect(alertText(host)).toContain('changed elsewhere')
  })
})

it('offers to take a saved text back', async () => {
  await openForEditing('before')
  await type(textarea(), 'after')
  await blur(textarea())
  expect(stored).toBe('after')
  const [toast] = useToastStore.getState().toasts
  expect(toast.message).toBe(`${ID}: description changed`)
  await act(async () => toast.undoFn!())
  await settle()
  expect(stored).toBe('before')
})

/** The test before can still add a message: leaving an editor saves its text. */
const discardedToast = () => useToastStore.getState().toasts.find(({ message }) => message.endsWith('changes discarded'))!

describe('cancelling', () => {
  it('Escape drops the changes without saving, and can be undone', async () => {
    const { host } = await openForEditing('before')
    await type(textarea(), 'after')
    await press(textarea(), 'Escape')
    expect(host.querySelector('textarea')).toBeNull()
    expect(writes()).toEqual([])
    const toast = discardedToast()
    await act(async () => toast.undoFn!())
    expect(textarea().value).toBe('after')
  })

  it('undoing it never overwrites text that was saved afterwards', async () => {
    const { host } = await openForEditing('before')
    await type(textarea(), 'discarded')
    await press(textarea(), 'Escape')
    const toast = discardedToast()
    await click(button('Edit'))
    await type(textarea(), 'newer')

    // Clicking Undo in the toast also takes the focus, which saves the newer text.
    await act(async () => { textarea().blur(); toast.undoFn!() })
    await settle()
    await settle()
    expect(stored).toBe('newer')
    expect(textarea().value).toBe('discarded')
    expect(alertText(host)).toContain('changed elsewhere')
    await blur(textarea())
    expect(stored).toBe('newer')
  })

  it('undoing it does not replace a newer draft that could not be saved', async () => {
    await openForEditing('before')
    await type(textarea(), 'discarded')
    await press(textarea(), 'Escape')
    const toast = discardedToast()
    await click(button('Edit'))
    await type(textarea(), 'newer')
    failWith = 'database is locked'
    await act(async () => { textarea().blur(); toast.undoFn!() })
    await settle()
    await settle()
    expect(textarea().value).toBe('newer')

    // The discarded text is still on offer once the newer draft is out of the way.
    failWith = null
    await click(button('Try again'))
    const offeredAgain = useToastStore.getState().toasts.find(({ message }) => message.includes('newer unsaved changes'))!
    await act(async () => offeredAgain.undoFn!())
    await settle()
    expect(textarea().value).toBe('discarded')
  })
})

describe('tools', () => {
  it('previews the source without saving it', async () => {
    const { host } = await openForEditing('a **bold** <id>')
    await click(button('Preview'))
    expect(host.querySelector('textarea')).toBeNull()
    expect(host.querySelector('.markdown strong')?.textContent).toBe('bold')
    await click(button('Preview'))
    expect(textarea().value).toBe('a **bold** <id>')
    expect(writes()).toEqual([])
  })

  it('stays open while the summary of a symbol has the focus', async () => {
    mockCommands({ lookup_symbols: ({ names }) => (names as string[]).map(name => ({
      symbol: { id: name, name, kind: 'Function', file: 'src/ipc.ts' }, callers: 1, same_name_count: 1,
    })) })
    useFieldDrafts.setState({ drafts: {
      [draftKey(PROJECT, ID)]: { text: 'Call lookupSymbols', base: 'before', status: 'editing' },
    } })
    stored = 'before'
    await renderApp(<TextFieldEditor task={issue()} project={PROJECT} field="description" onOpenImpact={() => {}} />)
    await click(button('Preview'))
    const mention = button('lookupSymbols')
    await act(async () => mention.focus())
    await press(mention, 'Enter')
    expect(document.activeElement).toBe(button('See what a change affects'))
    expect(findButton('Preview')).toBeDefined()
    expect(getDraft(draftKey(PROJECT, ID))?.status).toBe('editing')
  })

  it('returns to the text when the issue picker is cancelled', async () => {
    await openForEditing('text')
    await click(button('Link an issue'))
    expect(document.activeElement).not.toBe(textarea())
    await press(document.activeElement!, 'Escape')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(textarea())
    expect(textarea().value).toBe('text')
    expect(writes()).toEqual([])
  })

  it('formats the source around the caret only', async () => {
    await openForEditing('Vec<String>\nsecond')
    textarea().setSelectionRange(0, 0)
    await click(button('Checklist'))
    expect(textarea().value).toBe('- [ ] Vec<String>\nsecond')
  })

  it('starts an empty description', async () => {
    await open(null)
    await click(button('Add a description'))
    await type(textarea(), 'First')
    await blur(textarea())
    expect(stored).toBe('First')
    expect(findButton('Edit')).toBeDefined()
  })
})
