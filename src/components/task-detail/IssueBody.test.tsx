// @vitest-environment jsdom
import { useQuery } from '@tanstack/react-query'
import { act } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { IssueChange, IssueState, SeenIssue, TaskDetail } from '../../bindings'
import { createHandlers } from '../../demo/handlers'
import { parseOptions } from '../../demo/options'
import { DemoProject } from '../../demo/project'
import { useProjectStore } from '../../hooks/useProject'
import { commands, unwrap } from '../../ipc'
import { dayAfter } from '../../lib/issueChanges'
import { useChangeHistory } from '../../stores/changeHistory'
import { useFieldDrafts } from '../../stores/fieldDrafts'
import { blur, button, cleanupApps, click, findButton, mockCommands, press, renderApp, settle, textarea, type } from '../../test/renderApp'
import { useToastStore } from '../../stores/toasts'
import { IssueBody } from './IssueBody'

const PROJECT = '/repo'
/** Has a due date, texts, an estimate and a reference. */
const FULL = 'harbor-f2t'
/** Has only a title. */
const BARE = 'harbor-w8e'

let project: DemoProject
let calls: ReturnType<typeof mockCommands>

function Panel({ id }: { id: string }) {
  const { data } = useQuery<TaskDetail>({ queryKey: ['task', PROJECT, id], queryFn: () => unwrap(commands.getTask(PROJECT, id)) })
  return data ? <IssueBody task={data} project={PROJECT} onShowLinks={() => {}} /> : null
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  localStorage.clear()
  useProjectStore.setState({ activeProject: PROJECT })
  useFieldDrafts.setState({ drafts: {}, justSaved: null })
  useChangeHistory.setState({ entries: [] })
  useToastStore.setState({ toasts: [] })
  const options = parseOptions(new URLSearchParams())
  project = new DemoProject(options)
  const demo = createHandlers(options, project)
  calls = mockCommands({
    get_task: ({ issueId }) => structuredClone(demo.getTask(PROJECT, String(issueId))),
    get_task_summaries: ({ ids }) => demo.getTaskSummaries(PROJECT, ids as string[]),
    search_tasks: ({ query }) => demo.searchTasks(PROJECT, String(query)),
    change_issues: ({ issues, change }) => demo.changeIssues(PROJECT, issues as SeenIssue[], change as IssueChange),
    undo_issue_change: ({ change, before, after }) => demo.undoIssueChange(PROJECT, change as IssueChange, before as IssueState, after as IssueState),
    lookup_symbols: () => { throw 'gitnexus not found' },
  })
})
afterEach(async () => { await cleanupApps(); vi.unstubAllGlobals() })

async function open(id: string) {
  const app = await renderApp(<Panel id={id} />)
  await settle()
  return app
}
const later = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 60)) })
const entries = () => [...document.querySelectorAll('[role=menuitem]')].map(entry => entry.textContent)
async function add(name: string) {
  await click(button('Add a field'))
  const entry = [...document.querySelectorAll('[role=menuitem]')].find(item => item.textContent === name)
  if (!entry) throw new Error(`No ${name} in ${entries().join(', ')}`)
  await click(entry)
  // The menu gives the focus back to its button before the field takes it.
  const isOpen = () => ![null, document.body, findButton('Add a field')].includes(document.activeElement as HTMLElement) && !document.querySelector('[role=menu]')
  const end = Date.now() + 5000
  do await later()
  while (!isOpen() && Date.now() < end)
  expect(isOpen()).toBe(true)
}
const facts = (host: Element) => [...host.querySelectorAll('dt')].map(term => term.textContent)
const input = (name: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!
async function undo() {
  const [toast] = useToastStore.getState().toasts.slice(-1)
  await act(async () => toast.undoFn!())
  await settle()
}

it('shows only what is filled in, and offers the rest in one menu', async () => {
  const { host } = await open(BARE)
  expect(facts(host)).toEqual([])
  expect([...host.querySelectorAll('section')].map(section => section.getAttribute('aria-label'))).toEqual(['Description'])
  await click(button('Add a field'))
  expect(entries()).toEqual([
    'Due date', 'Put off until', 'Estimate', 'Reference', 'Acceptance criteria', 'Design', 'Notes', 'Part of', 'Waits for', 'Needed by', 'Found during',
  ])
})

it('does not offer what is there already', async () => {
  const { host } = await open(FULL)
  expect(facts(host)).toEqual(['Due date', 'Estimate', 'Reference'])
  await click(button('Add a field'))
  expect(entries()).toEqual(['Put off until', 'Part of', 'Waits for', 'Needed by', 'Found during'])
})

it('sets a due date, takes it back, and removes it', async () => {
  const { host } = await open(BARE)
  await add('Due date')
  await click(button(/^Tomorrow/))
  expect(facts(host)).toEqual(['Due date'])
  const tomorrow = new Date(`${dayAfter(new Date(), 1)}T00:00`).toISOString()
  expect(project.get(BARE).due_at).toBe(tomorrow)
  await undo()
  expect(project.get(BARE).due_at).toBeNull()
  expect(facts(host)).toEqual([])

  await add('Due date')
  await click(button(/^Today/))
  await click(button(/^Due date:/))
  await click(button('Remove the due date'))
  expect(project.get(BARE).due_at).toBeNull()
})

it('enters an estimate in hours and minutes, and explains what it cannot read', async () => {
  const { host } = await open(BARE)
  await add('Estimate')
  expect(document.activeElement).toBe(input('Estimate'))
  await type(input('Estimate'), 'a while')
  await press(input('Estimate'), 'Enter')
  expect(host.querySelector('[role=alert]')?.textContent).toBe('Enter hours and minutes, such as 1h 30m')
  await type(input('Estimate'), '1.5h')
  await press(input('Estimate'), 'Enter')
  expect(project.get(BARE).estimated_minutes).toBe(90)
  expect(button('Estimate: 1h 30m. Change')).toBeDefined()
})

it('leaves nothing behind when an added field stays empty', async () => {
  const { host } = await open(BARE)
  await add('Reference')
  await blur(input('Reference'))
  expect(facts(host)).toEqual([])
  await add('Design')
  expect(document.activeElement).toBe(textarea())
  await blur(textarea())
  expect(host.querySelector('textarea')).toBeNull()
  expect(calls.filter(call => call.command === 'change_issues')).toEqual([])
})

it('writes acceptance criteria in a section of their own', async () => {
  const { host } = await open(BARE)
  await add('Acceptance criteria')
  await type(textarea(), '- [ ] It keeps its position')
  await blur(textarea())
  expect(project.get(BARE).acceptance_criteria).toBe('- [ ] It keeps its position')
  expect(host.querySelector('section[aria-label="Acceptance criteria"]')?.textContent).toContain('It keeps its position')
  await undo()
  expect(project.get(BARE).acceptance_criteria).toBeNull()
})

it('shows both due dates when somebody else changed it first', async () => {
  const { host } = await open(FULL)
  project.edit(FULL, { due_at: new Date('2031-03-01T00:00').toISOString() })
  await click(button(/^Due date:/))
  await click(button(/^Today/))
  const alert = host.querySelector('[role=alert]')?.textContent
  expect(alert).toContain('Now in the issue: Mar 1, 2031.')
  await click(button('Use mine'))
  expect(project.get(FULL).due_at).toBe(new Date(`${dayAfter(new Date(), 0)}T00:00`).toISOString())
  expect(host.querySelector('[role=alert]')).toBeNull()
})

it('links another issue, and removes the link again', async () => {
  const { host } = await open(BARE)
  await add('Waits for')
  const search = document.querySelector<HTMLInputElement>('[role=dialog] input')!
  await type(search, 'manifest')
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 200)) })
  await settle()
  await click(button(/^harbor-e8m/))
  expect(project.get(BARE).dependencies).toEqual(['harbor-e8m'])
  expect(facts(host)).toEqual(['Waits for'])
  await click(button('Remove the link to harbor-e8m'))
  expect(project.get(BARE).dependencies).toEqual([])
  await undo()
  expect(project.get(BARE).dependencies).toEqual(['harbor-e8m'])
})

it('changes the parent', async () => {
  await open('harbor-9k2.4')
  expect(findButton('Take it out of harbor-9k2')).toBeDefined()
  await click(button('Take it out of harbor-9k2'))
  expect(project.get('harbor-9k2.4').parent).toBeNull()
  await undo()
  expect(project.get('harbor-9k2.4').parent).toBe('harbor-9k2')
})
