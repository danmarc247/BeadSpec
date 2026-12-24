// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FormulaForm, FormulaPreview, FormulaVariable } from '../../bindings'
import { useProjectStore } from '../../hooks/useProject'
import { useTextDrafts } from '../../stores/textDrafts'
import { cleanUp, click, find, findAll, mockBackend, render, type, wait } from '../../test/render'
import { StartFormulaDialog } from './StartFormulaDialog'

const PROJECT = '/projects/harbor'
const variable = (facts: Partial<FormulaVariable>): FormulaVariable => ({
  name: 'x', description: '', default: null, choices: [], pattern: null, kind: 'text', required: false, declared: true, ...facts,
})
const FORM: FormulaForm = {
  description: 'Inspect a berth', temporary: false,
  variables: [
    variable({ name: 'berth', description: 'Number of the berth', required: true, pattern: '^[A-Z][0-9]+$' }),
    variable({ name: 'days', default: '14', kind: 'number' }),
    variable({ name: 'season', default: 'spring', choices: ['spring', 'autumn'] }),
  ],
}
const plan = (...titles: string[]): FormulaPreview => ({ issues: titles.map((title, index) => ({ title, depth: index === 0 ? 0 : 1 })), output: null })
type Values = { name: string; value: string }[]

let onClose = vi.fn()
async function open(handlers: Parameters<typeof mockBackend>[0] = {}) {
  onClose = vi.fn()
  mockBackend({
    handlers: {
      read_formula: () => FORM,
      preview_formula: ({ values }) => plan('berth-inspection', `Inspect ${(values as Values)[0].value}`),
      start_formula: () => ({ id: 'B-1', issues: 2, label_problem: null }),
      ...handlers.handlers,
    },
  })
  const client = new QueryClient()
  await render(<QueryClientProvider client={client}><StartFormulaDialog project={PROJECT} name="berth-inspection" onClose={onClose} /></QueryClientProvider>)
  await wait()
}
/** Waits for an answer that comes after the pause in typing, or after the desktop side worked. */
async function until(check: () => void) {
  for (let left = 60; ; left--) {
    try { return check() } catch (error) { if (left === 0) throw error }
    await wait(25)
  }
}
const planned = () => until(() => expect(text()).toMatch(/Creates \d+ issue/))
const text = () => document.body.textContent ?? ''
const startButton = () => find<HTMLButtonElement>('button', /^Create/)
const berth = () => find<HTMLInputElement>('input', 'berth (required)')
const submit = () => act(async () => { document.querySelector('form')!.requestSubmit() })

beforeEach(() => {
  useProjectStore.setState({
    activeProject: PROJECT,
    workspaceContext: { branch: 'main', label_branch: 'branch:main', label_worktree: 'worktree:harbor', label_repo: 'repo:harbor' },
  })
  useTextDrafts.setState({ drafts: {} })
})
afterEach(cleanUp)

describe('StartFormulaDialog', () => {
  it('asks for the values, with descriptions and defaults, and starts at the first field', async () => {
    await open()
    expect(document.activeElement).toBe(berth())
    expect(text()).toContain('Number of the berth')
    expect(find<HTMLInputElement>('input', 'days').value).toBe('14')
    expect(document.querySelector('select')!.value).toBe('spring')
    expect(text()).toContain('The preview still needs these values: berth')
    // Nothing was typed yet, so there is nothing to complain about.
    expect(document.querySelectorAll('[role=alert]')).toHaveLength(0)
  })

  it('checks while typing and shows what would be created', async () => {
    const previews: Values[] = []
    await open({ handlers: { preview_formula: ({ values }) => { previews.push(values as Values); return plan('berth-inspection', `Inspect ${(values as Values)[0].value}`) } } })
    await type(berth(), 'a')
    expect(text()).toContain('This does not have the format ^[A-Z][0-9]+$')
    expect(berth().getAttribute('aria-invalid')).toBe('true')
    // Longer than the pause after which bd is asked.
    await wait(400)
    expect(previews).toHaveLength(0)

    await type(berth(), 'A7')
    expect(startButton().disabled).toBe(true)
    await planned()
    expect(text()).toContain('Creates 2 issues')
    expect(text()).toContain('Inspect A7')
    expect(startButton().textContent).toBe('Create 2 issues')
    expect(previews).toEqual([[{ name: 'berth', value: 'A7' }, { name: 'days', value: '14' }, { name: 'season', value: 'spring' }]])
  })

  it('never offers to start with a preview of other values', async () => {
    const answers: Record<string, () => void> = {}
    await open({
      handlers: {
        preview_formula: ({ values }) => new Promise(resolve => {
          const { value } = (values as Values)[0]
          answers[value] = () => resolve(plan('run', `Inspect ${value}`))
        }),
      },
    })
    await type(berth(), 'A7')
    await until(() => expect(answers.A7).toBeDefined())
    await type(berth(), 'B2')
    await until(() => expect(answers.B2).toBeDefined())
    await act(async () => answers.A7())
    await wait()
    expect(text()).not.toContain('Inspect A7')
    expect(startButton().disabled).toBe(true)
    await act(async () => answers.B2())
    await wait()
    await until(() => expect(text()).toContain('Inspect B2'))
    expect(startButton().disabled).toBe(false)
  })

  it('sends a number without the spaces around it', async () => {
    let sent: Values = []
    await open({ handlers: { preview_formula: ({ values }) => { sent = values as Values; return plan('run') } } })
    await type(find<HTMLInputElement>('input', 'days'), ' 30 ')
    await type(berth(), 'A7')
    await planned()
    expect(sent[1]).toEqual({ name: 'days', value: '30' })
  })

  it('points to the missing value when the user tries to start too early', async () => {
    await open()
    await act(async () => find<HTMLInputElement>('input', 'days').focus())
    await submit()
    expect(text()).toContain('A value is needed.')
    expect(document.activeElement).toBe(berth())
  })

  it('starts once, with the labels of the workspace, and offers to open the run', async () => {
    const starts: unknown[] = []
    await open({ handlers: { start_formula: args => { starts.push(args); return { id: 'B-1', issues: 2, label_problem: null } } } })
    await type(berth(), 'A7')
    await planned()
    await act(async () => { const form = document.querySelector('form')!; form.requestSubmit(); form.requestSubmit() })
    await until(() => expect(text()).toContain('berth-inspection was started'))
    expect(starts).toHaveLength(1)
    expect(starts[0]).toMatchObject({ projectPath: PROJECT, name: 'berth-inspection', values: [{ name: 'berth', value: 'A7' }, { name: 'days', value: '14' }, { name: 'season', value: 'spring' }] })
    expect(starts[0]).toMatchObject({ labels: ['branch:main', 'worktree:harbor', 'repo:harbor'] })
    expect(text()).toContain('2 issues created')
    expect(document.activeElement).toBe(find('button', 'Open it'))
    // The next start begins with an empty form.
    expect(useTextDrafts.getState().drafts).toEqual({})
    await click(find('button', 'Done'))
    expect(onClose).toHaveBeenCalled()
  })

  it('says when the new issues have no labels', async () => {
    await open({ handlers: { start_formula: () => ({ id: 'B-1', issues: 2, label_problem: 'database is locked' }) } })
    await type(berth(), 'A7')
    await planned()
    await click(startButton())
    await until(() => expect(text()).toContain('could not be added (database is locked)'))
  })

  it('shows what bd refuses, and keeps the values', async () => {
    let refuse = true
    await open({ handlers: { preview_formula: () => { if (refuse) throw 'variable "berth": taken'; return plan('run') } } })
    await type(berth(), 'A7')
    await until(() => expect(text()).toContain('This cannot be started: variable "berth": taken'))
    expect(startButton().disabled).toBe(true)
    refuse = false
    await click(find('button', 'Check again'))
    await planned()
    expect(startButton().disabled).toBe(false)
  })

  it('warns that the issues may exist when the answer got lost', async () => {
    await open({ handlers: { start_formula: () => { throw 'bd command timed out; its outcome may be uncertain' } } })
    await type(berth(), 'A7')
    await planned()
    await click(startButton())
    await until(() => expect(text()).toContain('The issues may have been created'))
    expect(berth().value).toBe('A7')
  })

  it('keeps the values when the dialog is closed and opened again', async () => {
    await open()
    await type(berth(), 'C4')
    await cleanUp()
    await open()
    expect(berth().value).toBe('C4')
  })

  it('starts a formula without values after the preview', async () => {
    await open({ handlers: { read_formula: () => ({ description: '', temporary: true, variables: [] }), preview_formula: () => plan('run', 'Step') } })
    await planned()
    expect(text()).toContain('Here it creates permanent ones')
    expect(startButton().textContent).toBe('Create 2 issues')
  })

  it('shows the text of bd when the preview cannot be read', async () => {
    await open({ handlers: { preview_formula: () => ({ issues: [], output: 'Dry run: something new' }) } })
    await type(berth(), 'A7')
    await until(() => expect(text()).toContain('Dry run: something new'))
    expect(startButton().textContent).toBe('Create issues')
    expect(startButton().disabled).toBe(false)
  })

  it('says why a formula cannot be read, and tries again', async () => {
    let broken = true
    await open({ handlers: { read_formula: () => { if (broken) throw 'formula not found'; return FORM } } })
    expect(text()).toContain('The formula cannot be read: formula not found')
    broken = false
    await click(find('button', 'Try again'))
    await wait()
    expect(findAll('input', 'berth (required)')).toHaveLength(1)
  })
})
