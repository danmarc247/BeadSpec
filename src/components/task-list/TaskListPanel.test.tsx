// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { HARBOR, click, closeApp, find, focus, press, renderApp, row, rowIds, settle, text, type } from '../../test/app'
import { changeableIssues } from '../../test/issues'

afterEach(closeApp)

const WORKSPACE = { branch: 'main', label_branch: 'branch:main', label_worktree: 'worktree:emb', label_repo: 'repo:emb' }
const panel = () => document.querySelector<HTMLElement>('[aria-label="Issues"]')!
const work = HARBOR.tasks.filter(t => !t.is_system)
/** One row per issue. WorkflowRuns.test.tsx covers the rows of workflow runs. */
const EACH = { workflowSteps: 'separate' }
const hash = () => JSON.parse(decodeURIComponent(window.location.hash.slice(1)))

describe('states', () => {
  it('shows a skeleton while loading', async () => {
    await renderApp({ handlers: { list_tasks: () => new Promise(() => {}) } })
    expect(panel().querySelector('[aria-label="Loading issues"]')).not.toBeNull()
    expect(text()).not.toContain('No matching issues')
  })

  it('shows why loading failed, retries, and leads to Health', async () => {
    let failing = true
    await renderApp({
      handlers: {
        list_tasks: () => {
          if (failing) throw 'dolt: connection refused'
          return { tasks: HARBOR.tasks, total_count: 21 }
        },
      },
    })
    await settle(200) // the app retries once by itself
    expect(panel().textContent).toContain('Could not load issues')
    expect(panel().textContent).toContain('dolt: connection refused')
    failing = false
    await click(find('button', 'Try again', panel()))
    expect(rowIds()).toContain('harbor-0ws')
  })

  it('keeps the last list when a refresh fails, and says so', async () => {
    let failing = false
    await renderApp({
      handlers: {
        list_tasks: () => {
          if (failing) throw 'dolt: connection refused'
          return { tasks: HARBOR.tasks, total_count: 21 }
        },
      },
    })
    failing = true
    await click(find('button', 'Refresh'))
    await settle(200)
    expect(panel().querySelector('[role=alert]')!.textContent).toContain('Could not refresh')
    expect(rowIds()).toContain('harbor-0ws')
  })

  it('offers to choose a project when none is open', async () => {
    await renderApp({ project: null })
    expect(panel().textContent).toContain('No project open')
    expect(text()).not.toMatch(/\d+ issues/)
    await click(find('button', 'Choose a project'))
    expect(find('button', 'harbor')).toBeTruthy()
  })

  it('says how to add the first issue to an empty project', async () => {
    await renderApp({ tasks: [] })
    expect(panel().textContent).toContain('No issues yet')
    expect(panel().textContent).toContain('Ctrl+Shift+N')
    expect(panel().textContent).toContain('New issue')
  })

  it('offers to clear filters that match nothing', async () => {
    await renderApp({ hash: EACH })
    await type(document.querySelector<HTMLInputElement>('#filter-search')!, 'no such issue')
    expect(panel().textContent).toContain('No matching issues')
    await click(find('button', 'Clear filters', panel()))
    expect(rowIds()).toHaveLength(work.length)
  })

  it('says that everything is finished, and shows the closed issues on request', async () => {
    const tasks = HARBOR.tasks.map(t => ({ ...t, status: 'closed' }))
    for (const view of ['all', 'ready'] as const) {
      await renderApp({ hash: { ...EACH, view, filters: { status: ['open', 'in_progress'] } }, handlers: { list_tasks: () => ({ tasks, total_count: tasks.length }), list_ready_issues: () => [] } })
      expect(panel().textContent).toContain('Everything is finished')
      expect(panel().textContent).not.toContain('No matching issues')
      await click(find('button', 'Show closed issues', panel()))
      expect(rowIds()).toHaveLength(work.length)
      await closeApp()
    }
  })

  it('names the person nothing is assigned to', async () => {
    await renderApp({ hash: { view: 'focus' }, settings: { actor: 'Ines' } })
    expect(panel().textContent).toContain('Nothing is assigned to Ines')
  })
})

describe('the Ready view', () => {
  it('lists what Beads reports with a reason per row', async () => {
    const app = await renderApp({ hash: { ...EACH, view: 'ready' } })
    expect(rowIds()).toEqual(HARBOR.ready.map(r => r.task.id))
    expect(panel().textContent).toContain('No blockers')
    expect(panel().textContent).toContain('Unblocked by:')
    expect(app.calls.find(c => c.command === 'list_ready_issues')?.args).toEqual({ projectPath: '/projects/harbor' })
  })

  it('has its own message when nothing is ready, and its own error', async () => {
    await renderApp({ hash: { view: 'ready' }, handlers: { list_ready_issues: () => [] } })
    expect(panel().textContent).toContain('Nothing is ready to start')
    await closeApp()
    await renderApp({ hash: { view: 'ready' }, handlers: { list_ready_issues: () => { throw 'bd ready failed' } } })
    await settle(200)
    expect(panel().textContent).toContain('bd ready failed')
  })
})

describe('counts and filters', () => {
  it('shows the project total whatever the filters are, and lets Closed and Blocked be picked', async () => {
    await renderApp({ hash: { filters: { status: ['open', 'in_progress'] } } })
    const total = () => find('button', /issues in this project/).getAttribute('aria-label')
    expect(total()).toMatch(/^12 issues/)
    const closed = find('button', 'Closed: 1')
    expect(find('button', 'Blocked: 1')).toBeTruthy()
    await click(closed)
    expect(rowIds()).toContain('harbor-bdz')
    expect(total()).toMatch(/^12 issues/)
  })

  it('offers every status in use and P0 to P4 in the menus, also those with no match', async () => {
    await renderApp({ hash: { filters: { search: 'overlapping' } } })
    await click(find('button', /^Status/, panel()))
    const options = () => Array.from(document.querySelectorAll('[role=checkbox]')).map(el => el.textContent)
    expect(options()).toEqual(['Open1', 'In Progress0', 'Blocked0', 'Deferred0', 'Closed0'])
    await click(document.querySelectorAll('[role=checkbox]')[4])
    expect(hash().filters.status).toEqual(['closed'])
    await press({ key: 'Escape', code: 'Escape' })
    await click(find('button', /^Priority/, panel()))
    expect(options()).toEqual(['P0 Critical0', 'P1 High0', 'P2 Medium0', 'P3 Low0', 'P4 Backlog0'])
  })

  it('keeps the stored status filter when another filter changes in Ready', async () => {
    await renderApp({ hash: { view: 'ready', filters: { status: ['open', 'in_progress'] } } })
    await type(document.querySelector<HTMLInputElement>('#filter-search')!, 'plan')
    expect(rowIds()).toEqual(['harbor-tzl.1', 'harbor-jv4'])
    expect(hash().filters).toEqual({ status: ['open', 'in_progress'], search: 'plan' })
  })

  it('shows system items only when switched on', async () => {
    await renderApp({ hash: { ...EACH, filters: {} } })
    expect(rowIds()).toHaveLength(12)
    const toggle = () => find('[role=switch]', 'Show system items (9)')
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    await click(toggle())
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    expect(rowIds()).toContain('harbor-mol-7qy')
    expect(hash().systemItems).toBe('on')
  })

  it('says how many issues the workspace scope hides, and shows them all', async () => {
    await renderApp({ hash: { ...EACH, filters: {} }, workspace: WORKSPACE })
    expect(rowIds()).toEqual(['harbor-0ws'])
    expect(panel().textContent).toContain('11 issues hidden by Workspace scope')
    await click(find('button', 'Show all', panel()))
    expect(rowIds()).toHaveLength(12)
  })

  it('does not scope a project whose issues have no such labels', async () => {
    await renderApp({ hash: { ...EACH, filters: {} }, workspace: { ...WORKSPACE, label_worktree: 'worktree:x', label_repo: 'repo:x' } })
    expect(rowIds()).toHaveLength(12)
    expect(text()).not.toContain('Workspace scope')
  })

  it('lists an issue once per label group it is in, with no issue lost', async () => {
    const twice = { ...HARBOR.tasks[0], labels: ['area:dock', 'area:tide'] }
    await renderApp({ hash: { ...EACH, filters: {}, groupBy: 'label:area' }, tasks: [twice, ...work.slice(1)] })
    expect(rowIds()).toHaveLength(13)
    expect(rowIds().filter(id => id === twice.id)).toHaveLength(2)
  })

  it('brings the grouping back at start, and not after it was cleared', async () => {
    const app = await renderApp({ stored: { groupBy: 'field:priority' }, hash: { ...EACH, filters: { search: 'no such issue' } } })
    expect(hash().groupBy).toBe('field:priority')
    await click(find('button', 'Clear', panel()))
    expect(rowIds()).toHaveLength(12)
    expect(hash().groupBy ?? null).toBeNull()
    expect(app.stored.groupBy).toBeUndefined()
  })
})

it('drops the selection when another project opens', async () => {
  const other = { project_path: '/projects/tidepool', project_id: 'p2', name: 'tidepool', prefix: 'tide', compatible: true, schema_message: '' }
  const harbor = { ...other, project_path: '/projects/harbor', project_id: 'p1', name: 'harbor', prefix: 'harbor' }
  await renderApp({
    handlers: {
      list_projects: () => [harbor, other],
      connect_project: ({ projectPath }) => projectPath === other.project_path ? other : harbor,
      list_tasks: ({ projectPath }) => {
        const tasks = projectPath === other.project_path ? [{ ...HARBOR.tasks[0], id: 'tide-1', status: 'open' }] : HARBOR.tasks
        return { tasks, total_count: tasks.length }
      },
    },
  })
  const rows = rowIds()
  await click(row(rows[0]))
  await click(row(rows[2]), { shiftKey: true })
  expect(text()).toContain('3 selected')
  await click(find('button', /^Project/))
  await click(find('button', /tidepool/))
  expect(rowIds()).toEqual(['tide-1'])
  expect(text()).not.toContain('selected')
})

describe('rows', () => {
  it('are as high as the density allows', async () => {
    for (const [density, height] of [['compact', '54px'], ['default', '60px'], ['comfortable', '68px']]) {
      await renderApp({ settings: { density } })
      expect(document.documentElement.dataset.density).toBe(density)
      expect(row('harbor-0ws').closest<HTMLElement>('[data-index]')!.style.height, density).toBe(height)
      // The row itself, plus the line under it, fills that and no more.
      expect(parseInt(row('harbor-0ws').parentElement!.style.height) + 1, density).toBe(parseInt(height))
      await closeApp()
    }
  })

  it('and tabs show a new title, label or priority at once', async () => {
    const issues = changeableIssues()
    await renderApp({
      handlers: { ...issues.handlers, update_task_field: ({ issueId, field, value }) => issues.set(String(issueId), { [String(field)]: value }) },
    })
    await click(row('harbor-yrh'))
    const tab = () => document.querySelector('[aria-label="Tabs"] [aria-current=true]')!
    expect(tab().textContent).toContain('Berth conflict report')

    await click(find('h1 button', 'Berth conflict report'))
    await type(document.activeElement as HTMLInputElement, 'Double booking report')
    await press({ key: 'Enter', code: 'Enter' })
    expect(row('harbor-yrh').textContent).toContain('Double booking report')
    expect(tab().textContent).toContain('Double booking report')

    await click(find('button', '+ Add label'))
    await type(document.activeElement as HTMLInputElement, 'dockside')
    await press({ key: 'Enter', code: 'Enter' })
    expect(row('harbor-yrh').textContent).toContain('dockside')

    await click(find('button', 'Priority: P1 High'))
    await click(find('button', /Backlog$/, document.querySelector('[data-radix-popper-content-wrapper]')!))
    expect(row('harbor-yrh').querySelector('[aria-label="Priority 4, backlog"]')).not.toBeNull()
  })

  it('keep the typed title in its field when saving fails, and show the old one after Escape', async () => {
    await renderApp({ handlers: { update_task_field: () => { throw 'database is read only' } } })
    await click(row('harbor-yrh'))
    await click(find('h1 button', 'Berth conflict report'))
    await type(document.activeElement as HTMLInputElement, 'Never saved')
    await press({ key: 'Enter', code: 'Enter' })
    expect(text()).toContain('Could not update the title: database is read only')
    expect((document.activeElement as HTMLInputElement).value).toBe('Never saved')
    expect(row('harbor-yrh').textContent).toContain('Berth conflict report')
    await press({ key: 'Escape', code: 'Escape' })
    expect(find('h1', 'Berth conflict report')).toBeTruthy()
  })

  it('titles the tabs of a restored workspace that are not open yet', async () => {
    const tabs = ['harbor-0ws', 'harbor-hpn'].map(id => ({ kind: 'task', id }))
    await renderApp({
      stored: {
        workspace: {
          root: { kind: 'leaf', id: 'p1', tabs, pinned: { 'harbor-0ws': true, 'harbor-hpn': true }, activeTabId: 'harbor-0ws' },
          activePaneId: 'p1', recentlyClosed: [],
        },
      },
    })
    expect(Array.from(document.querySelectorAll('[aria-label="Tabs"] [role=listitem]')).map(el => el.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Tide table importer')]),
    )
  })

  it('can be reached with Tab and opened with Enter', async () => {
    const app = await renderApp()
    await focus(row('harbor-hpn'))
    await press({ key: 'Enter', code: 'Enter' })
    expect(app.activeTab()).toBe('harbor-hpn')
  })
})
