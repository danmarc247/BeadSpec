// @vitest-environment jsdom
import { rendersDuring } from '../../test/renders' // before React
import { emit } from '@tauri-apps/api/event'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { HARBOR, PROJECT, click, closeApp, press, renderApp, row, settle, type } from '../../test/app'

afterEach(closeApp)

const refresh = async (ids: string[] = []) => {
  await act(() => emit('tasks_changed', { project: PROJECT, task_ids: ids }))
  await settle()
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

  it.each(['all', 'ready', 'needs-you', 'health', 'progress', 'changes'])('a refresh that brings nothing new renders nothing in the view %s', async view => {
    const { calls } = await renderApp({ hash: { view, filters: {} } })
    calls.length = 0
    const counts = await rendersDuring(() => refresh())

    expect(calls.map(call => call.command)).toContain('list_tasks')
    // Shows that the plans are being read.
    delete counts.RefreshState
    expect(counts).toEqual({})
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
