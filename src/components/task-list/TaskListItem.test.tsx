// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanUp, render } from '../../test/render'
import { TaskListItem } from './TaskListItem'

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true) })
afterEach(cleanUp)

describe('TaskListItem system record type badge', () => {
  it('renders a subtle type badge when is_system is true', async () => {
    await render(
      <TaskListItem
        task={{
          id: 'harbor-g1',
          title: 'Wait for CI gate',
          status: 'open',
          priority: 2,
          labels: [],
          is_system: true,
          task_type: 'gate',
        }}
      />,
      { parts: false },
    )

    const badge = document.querySelector('[data-system-type="gate"]')
    expect(badge).not.toBeNull()
    expect(badge?.textContent).toBe('gate')
    expect(badge?.getAttribute('title')).toBe('System record: gate')
  })

  it('does not render a system type badge for normal issues', async () => {
    await render(
      <TaskListItem
        task={{
          id: 'harbor-1',
          title: 'Regular task',
          status: 'open',
          priority: 2,
          labels: [],
          is_system: false,
          task_type: 'task',
        }}
      />,
      { parts: false },
    )

    expect(document.querySelector('[data-system-type]')).toBeNull()
  })

  it('shows one accessible status glyph without a duplicate status pill', async () => {
    await render(
      <TaskListItem
        task={{
          id: 'harbor-2',
          title: 'Active task',
          status: 'in_progress',
          priority: 1,
          labels: [],
        }}
      />,
      { parts: false },
    )

    const statusImg = document.querySelector('[role="img"][aria-label="In progress"]')
    expect(statusImg).not.toBeNull()
    expect(document.body.textContent).not.toContain('In progress')
  })
})
