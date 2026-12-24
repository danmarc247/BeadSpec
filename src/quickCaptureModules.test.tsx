// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import QuickCaptureApp from './QuickCaptureApp'
import { setQuickCaptureTitle } from './stores/quickCaptureTitle'
import { cleanUp, find, mockBackend, press, render, type } from './test/render'

afterEach(async () => {
  await cleanUp()
  setQuickCaptureTitle('')
})

const LABELS = { branch: 'main', label_branch: 'branch:main', label_worktree: 'worktree:harbor', label_repo: 'repo:harbor' }

async function open(hasBeads: boolean, modules?: object, handlers: Parameters<typeof mockBackend>[0] = {}) {
  vi.stubGlobal('localStorage', { getItem: () => modules ? JSON.stringify(modules) : null, setItem: () => {} })
  mockBackend({
    stored: { 'last-active-project': '/projects/harbor', settings: { theme: 'dark' } },
    handlers: {
      'plugin:window|hide': () => null,
      ...handlers.handlers,
      get_workspace_context: () => LABELS,
      detect_project_capabilities: () => ({
        has_beads: hasBeads, has_openspec: true, has_gas_city: false, has_gitnexus: false, has_git: true, detected_trackers: [],
      }),
    },
  })
  await render(<QuickCaptureApp />)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  return document.body.textContent ?? ''
}

describe('Quick Capture', () => {
  it('shows the labels it adds, but not while Git details are hidden', async () => {
    expect(await open(true)).toContain('branch:main')
    await cleanUp()
    const managerText = await open(true, { enableGitCodeViews: false, preset: 'pm' })
    expect(managerText).toContain('Create issue')
    expect(managerText).not.toContain('branch:')
  })

  it('offers no form in a project without Beads', async () => {
    const text = await open(false)
    expect(text).toContain('This project has no Beads')
    expect(text).not.toContain('Create issue')
  })

  it('creates one issue with its labels in one step, and is empty afterwards', async () => {
    const created: unknown[] = []
    await open(true, undefined, { handlers: { create_issue: args => { created.push(args); return 'web-app-k3f.2' } } })
    expect(document.body.textContent).toContain('harbor')
    const field = find<HTMLInputElement>('input', 'Title')
    await type(field, '  Paint the pier  ')
    field.focus()
    await act(async () => {
      for (let i = 0; i < 2; i++) field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    expect(created).toEqual([{
      projectPath: '/projects/harbor',
      issue: {
        title: 'Paint the pier', description: null, issue_type: 'task', priority: 2, assignee: null, parent: null,
        labels: ['branch:main', 'worktree:harbor', 'repo:harbor'],
      },
    }])
    expect(field.value).toBe('')
  })

  it('keeps the text when saving fails and when it is closed', async () => {
    await open(true, undefined, { handlers: { create_issue: () => { throw 'database is read only' } } })
    const field = find<HTMLInputElement>('input', 'Title')
    await type(field, 'Paint the pier')
    field.focus()
    await press('Enter')
    expect(find('[role=alert]', /database is read only/)).toBeTruthy()
    expect(field.value).toBe('Paint the pier')
    await press('Escape')
    expect(field.value).toBe('Paint the pier')
  })

  it('asks for a title', async () => {
    await open(true)
    find('input', 'Title').focus()
    await press('Enter')
    expect(find('[role=alert]', 'Enter a title')).toBeTruthy()
  })
})
