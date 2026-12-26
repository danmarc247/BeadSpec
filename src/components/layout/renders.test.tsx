// @vitest-environment jsdom
import { rendersDuring } from '../../test/renders' // before React
import { emit } from '@tauri-apps/api/event'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { HARBOR, PROJECT, click, closeApp, find, press, renderApp, row, settle, type } from '../../test/app'

afterEach(closeApp)

const refresh = async (ids: string[] = []) => {
  await act(() => emit('tasks_changed', { project: PROJECT, task_ids: ids }))
  // Changes are collected for a moment before anything is loaded.
  await settle(50)
}

describe('what renders again', () => {
  it('typing in the search leaves the rest of the window alone', async () => {
    await renderApp()
    await click(row(HARBOR.tasks.find(task => task.status === 'open')!.id))
    const counts = await rendersDuring(() => type(document.querySelector<HTMLInputElement>('#filter-search')!, 'a'))

    expect(counts).toMatchObject({ TaskListPanel: 1, FilterBar: 1 })
    const outside = ['AppLayout', 'TopBar', 'ViewSwitcher', 'ProjectSwitcher', 'WorkspaceRoot', 'TaskDetailPanel', 'HelpDock', 'ActionKeys']
    expect(Object.keys(counts).filter(name => outside.includes(name))).toEqual([])
  })

  it('moving the highlight renders the two rows it is about', async () => {
    await renderApp()
    await press({ key: 'j' })
    const counts = await rendersDuring(async () => { await press({ key: 'j' }) })

    expect(document.querySelectorAll('[data-issue-row]').length).toBeGreaterThan(5)
    expect(counts.TaskListItem).toBe(2)
  })

  it('another view leaves the parts of the top bar alone that stay the same', async () => {
    await renderApp()
    const counts = await rendersDuring(() => click(find('nav button', 'Focus')))

    expect(counts.ViewSwitcher).toBeGreaterThan(0)
    const same = ['ProjectSwitcher', 'NotificationBell', 'LiveModeToggle', 'RefreshButton', 'SettingsButton', 'LeafPane']
    expect(Object.keys(counts).filter(name => same.includes(name))).toEqual([])
  })

  it('a message leaves the rest of the window alone', async () => {
    await renderApp()
    const { useToastStore } = await import('../../stores/toasts')
    const counts = await rendersDuring(() => act(async () => { useToastStore.getState().add({ message: 'Saved' }) }))
    expect(document.body.textContent).toContain('Saved')
    expect(Object.keys(counts).filter(name => ['TaskListPanel', 'TaskListItem', 'LeafPane', 'TopBar', 'ProjectSwitcher', 'ActionKeys'].includes(name))).toEqual([])
  })

  it('a change of one issue leaves another open issue alone', async () => {
    let tasks = HARBOR.tasks
    const [shown, changed] = HARBOR.tasks.filter(task => task.status === 'open')
    await renderApp({ handlers: { list_tasks: () => ({ tasks, total_count: tasks.length, revision: 2 }) } })
    await click(row(shown.id))
    tasks = tasks.map(task => task.id === changed.id ? { ...task, title: 'Another title' } : task)
    const counts = await rendersDuring(() => refresh([changed.id]))

    expect(row(changed.id).textContent).toContain('Another title')
    expect(counts.TaskListItem).toBe(1)
    const outside = ['AppLayout', 'TopBar', 'LeafPane', 'TabBar', 'TaskDetailPanel']
    expect(Object.keys(counts).filter(name => outside.includes(name))).toEqual([])
  })

  it.each(['all', 'ready', 'board', 'needs-you', 'health', 'progress', 'changes'])('a refresh that brings nothing new renders nothing in the view %s', async view => {
    const { calls } = await renderApp({ hash: { view, filters: {} } })
    if (view === 'progress') {
      // Ensure the actual rendered Progress dashboard (not an error fallback) is under test.
      expect(document.querySelector('[data-tour="progress-overall"]')).not.toBeNull()
    }
    calls.length = 0
    const counts = await rendersDuring(() => refresh())

    expect(calls.map(call => call.command)).toContain('list_tasks')
    if (view === 'progress') {
      expect(calls.map(call => call.command)).toContain('get_progress_overview')
    }
    // Shows that the plans or progress overview are being read.
    delete counts.RefreshState
    expect(counts).toEqual({})
  })

  it('loads each plugin store file at most once and avoids redundant startup writes', async () => {
    const { calls } = await renderApp()
    const loadedFiles = calls
      .filter(call => call.command === 'plugin:store|load')
      .map(call => String(call.args.path))
    expect(loadedFiles.length).toBeGreaterThan(0)
    expect(loadedFiles).toEqual([...new Set(loadedFiles)])
    expect(calls.filter(call => call.command === 'plugin:store|save')).toEqual([])
  })

  it('a refresh asks each question once', async () => {
    const { calls } = await renderApp()
    calls.length = 0
    await refresh()

    const commands = calls.map(call => call.command)
    expect(commands).toEqual([...new Set(commands)])
    expect(commands.length).toBeLessThanOrEqual(6)
  })
})
