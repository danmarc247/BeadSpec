// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImportChoices, ImportIssue, ImportPreview, ImportTask } from '../../../bindings'
import { useToastStore } from '../../../stores/toasts'
import { useProjectStore } from '../../../hooks/useProject'
import { useChangeHistory } from '../../../stores/changeHistory'
import { button, cleanupApps, click, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { ImportDialog } from '../ImportDialog'

const PROJECT = '/projects/harbor'
const CHANGE = 'add-berth-reservations'

const issue = (id: string, values: Partial<ImportIssue> = {}): ImportIssue => ({ id, title: `Issue ${id}`, status: 'open', labels: [], waits_for: [], ...values })
const task = (line: number, values: Partial<ImportTask> = {}): ImportTask => ({
  file: 'tasks.md', line, number: `1.${line}`, text: `Task ${line}`, section: '1. Storage', done: false, state: 'new', issues: [], new_title: null, after: [], ...values,
})
const preview = (tasks: ImportTask[], values: Partial<ImportPreview> = {}): ImportPreview => ({
  epic: null, epic_title: `OpenSpec: ${CHANGE}`, labels: [`openspec:${CHANGE}`, 'repo:harbor'], tasks, removed: [], other: [], fingerprint: 'f1', ...values,
})
const RESULT = { epic_id: 'h-e', epic_created: true, created: ['h-1', 'h-2'], renamed: [], problems: [] as string[], undo: null }

const dialog = () => document.querySelector<HTMLElement>('[role=dialog]')!
const box = (name: string) => [...dialog().querySelectorAll<HTMLInputElement>('input[type=checkbox]')].find(({ labels }) => labels![0].textContent.includes(name))!
const imported = (calls: Array<{ command: string; args: Record<string, unknown> }>) =>
  calls.filter(call => call.command === 'run_import').map(call => call.args.choices as ImportChoices)

async function open(plan: ImportPreview | (() => ImportPreview), handlers: Parameters<typeof mockCommands>[0] = {}) {
  const calls = mockCommands({
    list_tasks: () => ({ tasks: [], total_count: 0, revision: 1 }),
    preview_import: () => (typeof plan === 'function' ? plan() : plan),
    run_import: () => RESULT,
    ...handlers,
  })
  const onClose = vi.fn()
  await renderApp(<ImportDialog project={PROJECT} change={CHANGE} onClose={onClose} />)
  await settle()
  return { calls, onClose }
}

beforeEach(() => {
  useProjectStore.setState({ activeProject: PROJECT })
  useChangeHistory.setState({ entries: [] })
  useToastStore.setState({ toasts: [] })
})
afterEach(cleanupApps)

describe('ImportDialog', () => {
  it('shows the epic, the issues, their labels and their order, and imports nothing before the button is pressed', async () => {
    const { calls } = await open(preview([task(1), task(2, { after: [1] })]))
    expect(dialog().textContent).toContain('Creates 1 epic and 2 issues.')
    expect(dialog().textContent).toContain(`openspec:${CHANGE}`)
    expect(button('1.2: Waits for 1.1')).toBeTruthy()
    expect(imported(calls)).toEqual([])

    await click(button('Create 2 issues'))
    await settle()
    expect(imported(calls)).toEqual([{ fingerprint: 'f1', create: [{ line: 1, after: [] }, { line: 2, after: [1] }], rename: [] }])
    expect(dialog().textContent).toContain('Created 1 epic and 2 issues.')
    expect(document.activeElement).toBe(button('Done'))
  })

  it('leaves out a task or a section, and says what no longer waits', async () => {
    const { calls } = await open(preview([task(1), task(2, { after: [1] }), task(3, { section: '2. API' })]))
    await click(box('Task 1'))
    expect(box('1. Storage').indeterminate).toBe(true)
    expect(dialog().textContent).toContain('Would wait for 1.1, which is left out.')
    await click(box('2. API'))
    await click(button('Create 1 issue'))
    await settle()
    expect(imported(calls)[0].create).toEqual([{ line: 2, after: [] }])
  })

  it('changes the order of all tasks or of one', async () => {
    const { calls } = await open(preview([task(1), task(2), task(3)]))
    await click(button('One after another'))
    expect(button('1.3: Waits for 1.2')).toBeTruthy()
    await click(button('1.3: Waits for 1.2'))
    await click([...document.querySelectorAll<HTMLElement>('[role=checkbox]')].find(option => option.textContent === '1.1 Task 1')!)
    expect(dialog().textContent).toContain('You set the order yourself.')
    await click(button('Create 3 issues'))
    await settle()
    expect(imported(calls)[0].create).toEqual([{ line: 1, after: [] }, { line: 2, after: [1] }, { line: 3, after: [1, 2] }])
  })

  it('keeps an issue that differs unless the user decides otherwise', async () => {
    const changed = task(1, { state: 'rewritten', issues: [issue('h-9', { title: '1.1 Old text' })], new_title: '1.1 Task 1' })
    const { calls } = await open(preview([changed], { epic: issue('h-e'), removed: [issue('h-8')], other: [issue('h-7')] }))
    expect(dialog().textContent).toContain('Nothing is created or changed. 3 issues stay as they are.')
    expect(button('Import').hasAttribute('disabled')).toBe(true)
    expect(dialog().textContent).toContain('No longer in the tasks (1)')

    await click(button('Rename the issue'))
    expect(dialog().textContent).toContain('The issue will be called “1.1 Task 1”.')
    await click(button('Rename 1 issue'))
    await settle()
    expect(imported(calls)).toEqual([{ fingerprint: 'f1', create: [], rename: ['h-9'] }])
  })

  it('has nothing to import a second time', async () => {
    await open(preview([task(1, { state: 'linked', issues: [issue('h-1', { waits_for: ['h-0'], labels: ['docs'] })] })], { epic: issue('h-e') }))
    expect(dialog().textContent).toContain('Every open task has an issue. There is nothing to import.')
    expect(dialog().textContent).toContain('Waits for h-0 · docs')
    expect([...dialog().querySelectorAll('button')].some(({ textContent }) => /^Create|^Import$/.test(textContent))).toBe(false)
  })

  it('shows a new preview when the tasks changed in the meantime', async () => {
    let plan = preview([task(1)])
    const { calls } = await open(() => plan, { run_import: () => { throw 'The tasks or their issues changed after this preview. Nothing was imported.' } })
    plan = preview([task(1), task(2)], { fingerprint: 'f2' })
    await click(button('Create 1 issue'))
    await settle()
    expect(imported(calls)).toHaveLength(1)
    expect(dialog().textContent).toContain('Nothing was imported.')
    expect(button('Create 2 issues')).toBeTruthy()
  })

  it('says why there is no preview, and tries again', async () => {
    let works = false
    await open(() => { if (!works) throw 'Cannot read this change’s tasks.md'; return preview([task(1)]) })
    expect(dialog().querySelector('[role=alert]')!.textContent).toContain('Cannot read this change')
    works = true
    await click(button('Try again'))
    await settle()
    expect(button('Create 1 issue')).toBeTruthy()
  })

  it('shows what did not work, and undoes the import', async () => {
    const mark = { id: 'h-1', revision: '1', labels: [], comments: 0, links: 0 }
    const { calls, onClose } = await open(preview([task(1)]), {
      run_import: () => ({ ...RESULT, problems: ['h-3 was not renamed.'], undo: { created: [mark], renamed: [] } }),
      undo_import: () => ({ kind: 'undone' }),
    })
    await click(button('Create 1 issue'))
    await settle()
    expect(dialog().querySelector('[role=alert]')!.textContent).toContain('h-3 was not renamed.')
    await click(button('Undo the import'))
    await settle()
    expect(onClose).toHaveBeenCalled()
    expect(calls.find(call => call.command === 'undo_import')?.args.record).toEqual({ created: [mark], renamed: [] })
    expect(useToastStore.getState().toasts.map(toast => toast.message)).toEqual([`Undone: the import of ${CHANGE}.`])
  })
})
