// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { NewIssue } from '../../bindings'
import { PROJECT, click, closeApp, find, press, renderApp, settle, text, type, type AppOptions } from '../../test/app'
import { changeableIssues } from '../../test/issues'

afterEach(closeApp)

const dialog = () => document.querySelector<HTMLElement>('[role=dialog][data-state=open]')
const field = (label: string) => {
  const found = [...document.querySelectorAll('label')].find(element => element.textContent === label)
  const control = found && document.getElementById(found.htmlFor)
  if (!control) throw new Error(`No field ${label}`)
  return control as HTMLInputElement
}
const pick = async (label: string, value: string) => {
  const select = field(label) as unknown as HTMLSelectElement
  await act(async () => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })) })
}
const save = () => press({ key: 'Enter', code: 'Enter', ctrlKey: true }, field('Title'))

async function open(options: AppOptions = {}) {
  const issues = changeableIssues()
  const app = await renderApp({ ...options, handlers: { ...issues.handlers, ...options.handlers } })
  await press({ key: 'n', code: 'KeyN' })
  const created = () => app.calls.filter(call => call.command === 'create_issue').map(call => ({ path: call.args.projectPath, issue: call.args.issue as NewIssue }))
  return { ...app, issues, created }
}

describe('a new issue', () => {
  it('is created with everything that was filled in, then opened', async () => {
    const { created, activeTab } = await open({
      handlers: { list_changes: () => [{ slug: 'berth-plan', is_archived: false }, { slug: 'old-plan', is_archived: true }] },
      workspace: { branch: 'main', label_branch: 'branch:main', label_worktree: 'worktree:harbor', label_repo: 'repo:harbor' } as AppOptions['workspace'],
    })
    expect(document.activeElement).toBe(field('Title'))
    await type(field('Title'), '  Paint "the pier"; $(id)  ')
    await type(find('textarea', /^Description/, dialog()!) as HTMLTextAreaElement, 'Two **coats**.\n')
    await pick('Type', 'bug')
    await pick('Priority', '1')
    await type(field('Assignee'), 'rosa')
    await type(field('Labels'), 'paint')
    await press({ key: 'Enter', code: 'Enter' }, field('Labels'))
    await pick('Part of plan', 'berth-plan')
    expect([...field('Part of plan').querySelectorAll('option')].map(option => option.textContent)).toEqual(['None', 'berth-plan'])
    await save()
    expect(created()).toEqual([{
      path: PROJECT,
      issue: {
        title: 'Paint "the pier"; $(id)', description: 'Two **coats**.\n', issue_type: 'bug', priority: 1, assignee: 'rosa', parent: null,
        labels: ['branch:main', 'worktree:harbor', 'repo:harbor', 'paint', 'openspec:berth-plan'],
      },
    }])
    expect(document.activeElement?.textContent).toBe('Open it')
    const id = /(\S+) was created/.exec(dialog()!.textContent!)![1]
    await click(find('button', 'Open it'))
    expect(activeTab()).toBe(id)
  })

  it('opens from the button next to the search', async () => {
    await renderApp()
    await click(find('section[aria-label=Issues] button', 'New issue'))
    expect(document.activeElement).toBe(field('Title'))
  })

  it('offers another one, which keeps the type and labels but no text', async () => {
    const { created } = await open()
    await type(field('Title'), 'First')
    await pick('Type', 'bug')
    await save()
    await click(find('button', 'Create another'))
    expect(document.activeElement).toBe(field('Title'))
    expect(field('Title').value).toBe('')
    expect(field('Type').value).toBe('bug')
    await type(field('Title'), 'Second')
    await save()
    expect(created().map(({ issue }) => [issue.title, issue.issue_type])).toEqual([['First', 'bug'], ['Second', 'bug']])
  })

  it('keeps the draft when it is closed', async () => {
    await open()
    await type(field('Title'), 'Half a thought')
    await press({ key: 'Escape', code: 'Escape' })
    expect(dialog()).toBeNull()
    await press({ key: 'n', code: 'KeyN' })
    expect(field('Title').value).toBe('Half a thought')
    await click(find('button', 'Clear', dialog()!))
    expect(field('Title').value).toBe('')
  })

  it('keeps the draft when saving fails, and warns when the issue may exist', async () => {
    let error = 'validation failed: title'
    await open({ handlers: { create_issue: () => { throw error } } })
    await type(field('Title'), 'Paint the pier')
    await save()
    expect(find('[role=alert]', /Not created: validation failed/)).toBeTruthy()
    expect(field('Title').value).toBe('Paint the pier')
    error = 'operation timed out'
    await save()
    expect(find('[role=alert]', /may have been created/)).toBeTruthy()
  })

  it('is created once, however often Enter is pressed', async () => {
    let answer = () => {}
    const { created } = await open({ handlers: { create_issue: () => new Promise(resolve => { answer = () => resolve('harbor-one') }) } })
    await type(field('Title'), 'Only once')
    await save()
    await save()
    expect(created()).toHaveLength(1)
    await act(async () => { answer() })
    await settle()
    expect(text()).toContain('harbor-one was created')
  })

  it('needs a title', async () => {
    const { created } = await open()
    await save()
    expect(find('[role=alert]', 'Enter a title')).toBeTruthy()
    expect(field('Title').getAttribute('aria-invalid')).toBe('true')
    await type(field('Title'), 'x'.repeat(501))
    await save()
    expect(find('[role=alert]', /1 character(s)? too long/)).toBeTruthy()
    expect(created()).toEqual([])
  })

  it('shows issues that may be the same', async () => {
    const { activeTab, calls } = await open({
      handlers: { find_similar_issues: () => [{ id: 'harbor-yrh', title: 'Berth conflict report', status: 'closed' }] },
    })
    await type(field('Title'), 'Berth conflicts report')
    await settle(60)
    expect(calls.find(({ command }) => command === 'find_similar_issues')?.args).toEqual({ projectPath: PROJECT, title: 'Berth conflicts report' })
    expect(text()).toContain('Maybe this exists already')
    await click(find('button', 'Berth conflict report, Closed', dialog()!))
    expect(activeTab()).toBe('harbor-yrh')
  })

  it('leads to the import from a code scan', async () => {
    await open()
    await click(find('button', 'Import from a code scan', dialog()!))
    expect(text()).toContain('A SARIF file')
  })

  it('stays with its project', async () => {
    const { created } = await open()
    await type(field('Title'), 'For harbor')
    const { useProjectStore } = await import('../../hooks/useProject')
    const go = async (path: string) => { await act(async () => { useProjectStore.getState().setActiveProject(path) }); await settle() }
    await go('/projects/quay')
    expect(dialog()).toBeNull()
    await press({ key: 'n', code: 'KeyN' })
    expect(field('Title').value).toBe('')
    await press({ key: 'Escape', code: 'Escape' })
    await go(PROJECT)
    await press({ key: 'n', code: 'KeyN' })
    expect(field('Title').value).toBe('For harbor')
    await save()
    expect(created()[0].path).toBe(PROJECT)
  })
})
