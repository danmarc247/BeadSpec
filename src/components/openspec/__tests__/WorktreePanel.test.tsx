// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChangeWorktree, WorktreeRemoveOutcome } from '../../../bindings'
import { useProjectStore } from '../../../hooks/useProject'
import { button, cleanupApps, click, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { WorktreePanel } from '../WorktreePanel'

const PROJECT = '/projects/harbor'
const CHANGE = 'add-berth-reservations'

beforeEach(() => {
  useProjectStore.setState({ activeProject: PROJECT })
})

afterEach(async () => {
  await cleanupApps()
})

describe('WorktreePanel', () => {
  it('creates a worktree and requires confirmation when removing a dirty worktree', async () => {
    let current: ChangeWorktree[] = []
    const removeCalls: { path: string; confirmed: boolean | null }[] = []

    mockCommands({
      list_change_worktrees: () => current,
      create_change_worktree: () => {
        const created: ChangeWorktree = {
          path: '/projects/harbor-worktrees/add-berth-reservations',
          branch: 'change/add-berth-reservations',
          head: '4be1c07',
          is_main: false,
          is_dirty: true,
          uncommitted_count: 1,
          unpushed_commits: 1,
        }
        current = [created]
        return created
      },
      remove_change_worktree: (args): WorktreeRemoveOutcome => {
        const path = String(args.worktreePath)
        const confirmed = (args.confirmed as boolean | null | undefined) ?? false
        removeCalls.push({ path, confirmed })
        if (!confirmed) {
          return {
            outcome: 'needs_confirmation',
            path,
            dirty_files: [' M src/berths.ts'],
            unpushed_commits: 1,
            reason: 'This worktree has 1 uncommitted change and 1 unmerged commit.',
          }
        }
        current = []
        return { outcome: 'removed', path }
      },
      'plugin:store|load': () => null,
    })

    const { host } = await renderApp(<WorktreePanel project={PROJECT} change={CHANGE} />)
    await settle()

    expect(host.textContent).toContain('No worktree exists for this change yet')
    await click(button('Create worktree'))
    await settle()

    expect(host.textContent).toContain('change/add-berth-reservations')
    expect(host.textContent).toContain('/projects/harbor-worktrees/add-berth-reservations')

    // First remove click asks for confirmation without forcing removal.
    await click(button('Remove worktree'))
    await settle()
    expect(removeCalls).toEqual([
      { path: '/projects/harbor-worktrees/add-berth-reservations', confirmed: false },
    ])
    expect(document.body.textContent).toContain('Remove worktree with unsaved work?')
    expect(document.body.textContent).toContain('src/berths.ts')

    // Confirming removal passes confirmed=true and clears the active worktree.
    await click(button('Remove worktree anyway'))
    await settle()
    expect(removeCalls).toHaveLength(2)
    expect(removeCalls[1].confirmed).toBe(true)
    expect(host.textContent).toContain('No worktree exists for this change yet')
  })

  it('explains local-only availability for SSH projects without calling worktree commands', async () => {
    let called = false
    mockCommands({
      list_change_worktrees: () => {
        called = true
        return []
      },
      'plugin:store|load': () => null,
    })

    const { host } = await renderApp(
      <WorktreePanel project="ssh://harbor-box/srv/harbor" change={CHANGE} />,
    )
    await settle()

    expect(called).toBe(false)
    expect(host.textContent).toContain('local projects only')
  })
})
