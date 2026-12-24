// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest'
import { act } from 'react'
import type { ChangeOutcome, IssueState } from '../../bindings'
import { useFieldDrafts } from '../../stores/fieldDrafts'
import { detailOf, HARBOR } from '../../test/app'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type } from '../../test/renderApp'
import { InlineTitle } from './InlineTitle'

beforeEach(() => useFieldDrafts.setState({ drafts: {}, justSaved: null }))
afterEach(cleanupApps)

const task = detailOf(HARBOR.tasks[0])
const field = () => document.querySelector<HTMLInputElement>('input')!
const press = (key: string) => act(async () => { field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })) })
const state = (value: string): IssueState => ({
  id: task.id, issue_type: 'task', status: task.status, priority: task.priority, assignee: null, labels: [], defer_until: null, close_reason: null,
  revision: null, updated_at: null, value,
})
const answer = (outcome: ChangeOutcome) => ({ change_issues: () => [{ id: task.id, outcome }] })
const locked = answer({ kind: 'failed', error: 'database is locked', refusal: null })

async function edit(text: string) {
  await click(document.querySelector('h1 button')!)
  await type(field(), text)
}

it('saves the title with Enter and leaves it alone with Escape', async () => {
  const calls = mockCommands(answer({ kind: 'changed', before: state(task.title), after: state('Another title') }))
  await renderApp(<InlineTitle task={task} project="/repo" />)
  await edit('Another title')
  await press('Escape')
  expect(field()).toBeNull()
  expect(calls.filter(call => call.command === 'change_issues')).toEqual([])

  await edit('  Another title ')
  await press('Enter')
  await settle()
  expect(calls.find(call => call.command === 'change_issues')?.args).toMatchObject({
    issues: [{ id: task.id, value: task.title }], change: { kind: 'edit', field: 'title', value: 'Another title' },
  })
  expect(field()).toBeNull()
})

it('does not accept an empty title', async () => {
  const calls = mockCommands({})
  await renderApp(<InlineTitle task={task} project="/repo" />)
  await edit('  ')
  await press('Enter')
  expect(document.querySelector('[role=alert]')?.textContent).toBe('Enter a title')
  expect(calls.filter(call => call.command === 'change_issues')).toEqual([])
})

it('keeps the typed title when saving fails', async () => {
  mockCommands(locked)
  await renderApp(<InlineTitle task={task} project="/repo" />)
  await edit('Another title')
  await press('Enter')
  await settle()
  expect(field().value).toBe('Another title')
  expect(document.querySelector('[role=alert]')?.textContent).toContain('database is locked')
  expect(document.activeElement).toBe(field())
})

it('does not take the focus from another field when saving fails late', async () => {
  let fail = () => {}
  mockCommands({ change_issues: () => new Promise((_, reject) => { fail = () => reject('database is locked') }) })
  await renderApp(<><InlineTitle task={task} project="/repo" /><textarea /></>)
  await edit('Another title')
  const elsewhere = document.querySelector('textarea')!
  await act(async () => elsewhere.focus())
  await act(async () => fail())
  await settle()
  expect(field().value).toBe('Another title')
  expect(document.activeElement).toBe(elsewhere)
})

it('shows both titles when somebody else changed it, and saves the chosen one', async () => {
  let stored = 'Theirs'
  const calls = mockCommands({
    change_issues: ({ issues, change }) => {
      const [seen] = issues as Array<{ value: string }>
      if (seen.value !== stored) return [{ id: task.id, outcome: { kind: 'conflict', now: state(stored) } }]
      const before = state(stored)
      stored = (change as { value: string }).value
      return [{ id: task.id, outcome: { kind: 'changed', before, after: state(stored) } }]
    },
  })
  const { rerender } = await renderApp(<InlineTitle task={task} project="/repo" />)
  await edit('Mine')
  await press('Enter')
  await settle()
  await rerender(<InlineTitle task={{ ...task, title: 'Theirs' }} project="/repo" />)
  expect(document.querySelector('[role=alert]')?.textContent).toContain('You entered: Mine. Now in the issue: Theirs.')
  expect(field().value).toBe('Mine')
  await click(button('Use mine'))
  await settle()
  expect(stored).toBe('Mine')
  expect(calls.filter(call => call.command === 'change_issues')).toHaveLength(2)
})
