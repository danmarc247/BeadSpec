// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../../hooks/useProject'
import { cleanupApps, click, mockCommands, renderApp, settle } from '../../test/renderApp'
import { TaskMappingPanel } from './TaskMappingPanel'

beforeEach(() => {
  useProjectStore.setState({ activeProject: '/repo/demo' })
})

afterEach(async () => {
  useProjectStore.setState({ activeProject: null })
  await cleanupApps()
})

describe('TaskMappingPanel', () => {
  it('renders bound and unbound rows and syncs missing tasks cleanly', async () => {
    let synced = false
    mockCommands({
      get_change_task_mapping: () => ({
        has_legacy_orphans: false,
        tasks: [
          {
            num: '1.1',
            description: 'Add mapping types',
            checked: true,
            beads_issue_id: 'BEAD-1',
            beads_status: 'closed',
          },
          {
            num: '1.2',
            description: 'Add sync command',
            checked: false,
            beads_issue_id: synced ? 'BEAD-2' : null,
            beads_status: synced ? 'open' : null,
          },
        ],
      }),
      sync_missing_beads_tasks: () => {
        synced = true
        return { created: ['BEAD-2'], errors: [] }
      },
    })

    await renderApp(<TaskMappingPanel changeSlug="demo-change" epicId="BEAD-EPIC" />)
    await settle()

    const panel = document.querySelector<HTMLElement>('[data-testid="task-mapping-panel"]')
    expect(panel).not.toBeNull()
    expect(panel!.textContent).toContain('1.1')
    expect(panel!.textContent).toContain('BEAD-1')
    expect(panel!.textContent).toContain('1.2')
    expect(panel!.textContent).toContain('unbound')

    const syncBtn = Array.from(panel!.querySelectorAll<HTMLButtonElement>('button')).find(
      b => b.textContent?.includes('Sync 1 missing'),
    )
    expect(syncBtn).toBeDefined()
    await click(syncBtn!)
    await settle()

    expect(synced).toBe(true)
    expect(panel!.textContent).toContain('BEAD-2')
  })

  it('disables sync and shows notice when legacy orphans are detected', async () => {
    mockCommands({
      get_change_task_mapping: () => ({
        has_legacy_orphans: true,
        tasks: [
          {
            num: '1.1',
            description: 'Legacy unlabelled task',
            checked: false,
            beads_issue_id: null,
            beads_status: null,
          },
        ],
      }),
    })

    await renderApp(<TaskMappingPanel changeSlug="legacy-change" epicId="BEAD-EPIC" />)
    await settle()

    const panel = document.querySelector<HTMLElement>('[data-testid="task-mapping-panel"]')
    expect(panel).not.toBeNull()
    expect(panel!.textContent).toContain('Older-style import detected')
    expect(panel!.textContent).not.toContain('Sync 1 missing')
  })
})
