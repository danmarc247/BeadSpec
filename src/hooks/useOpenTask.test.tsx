// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HARBOR, click, closeApp, detailOf, doubleClick, find, press, renderApp, row, settle, text, type } from '../test/app'
import type { ChangeInfo } from '../bindings'

afterEach(closeApp)

const SCHEDULER = 'harbor-0ws'
const REPORT = 'harbor-yrh'
const IMPORTER = 'harbor-hpn'
const EPIC = 'harbor-tzl'

/** The issue is on screen: a work view is showing and its detail header has the id. */
function expectOpen(app: { activeTab: () => string | null }, id: string) {
  expect(app.activeTab()).toBe(id)
  expect(document.querySelector('[aria-label="Issues"]')).not.toBeNull()
  expect(Array.from(document.querySelectorAll('.select-all')).map(el => el.textContent)).toContain(id)
}

function currentHash(): Record<string, unknown> {
  return JSON.parse(decodeURIComponent(window.location.hash.slice(1)))
}

const change: ChangeInfo = {
  name: 'berths', slug: 'berths', is_archived: false,
  has_proposal: true, has_design: false, has_tasks: true, last_modified: null, specs: ['docking'],
}
const changeHandlers = {
  list_changes: () => [change],
  list_change_summaries: () => ({
    revision: 1,
    beads_error: null,
    changes: [{
      info: change,
      tasks: { state: 'counted', done: 1, total: 3 },
      beads: {
        state: 'imported',
        done: 1,
        total: 3,
        epic_id: EPIC,
        upstream: [{ slug: 'tides', epic_id: IMPORTER }],
        downstream: [],
      },
    }],
  }),
  get_change_progress: () => ({ done: 1, total: 3 }),
  get_change_beads_progress: () => ({ done: 1, total: 3, epic_id: EPIC }),
  get_epic_ready_snapshot: () => ({
    ready: [REPORT],
    blocked: [{ blocker_id: SCHEDULER, blocker_title: 'Dock scheduler accepts overlapping berths', blocker_status: 'open' }],
    paused_task_ids: [], total_open: 2, total_in_progress: 0, source: 'native_ready',
  }),
}

describe('opening an issue', () => {
  it('works from the command palette in any view', async () => {
    const app = await renderApp({ hash: { view: 'health' } })
    await press({ key: 'k', code: 'KeyK', ctrlKey: true })
    await type(document.querySelector<HTMLInputElement>('[role=dialog] input')!, 'berth plan')
    // The debounce ends before the search reply and the React render.
    const result = await vi.waitFor(async () => {
      await settle()
      return find('[role=dialog] button', /Print berth plan/)
    }, { timeout: 3000 })
    await click(result)
    expectOpen(app, 'harbor-jv4')
    expect(currentHash().view).toBe('all')
  })

  it('works from "Needs you", keeping the id exactly as Beads wrote it', async () => {
    const mixedCase = { ...HARBOR.tasks[0], id: 'Harbor-7Qy' }
    const app = await renderApp({
      hash: { view: 'needs-you' },
      tasks: [mixedCase],
      handlers: {
        get_needs_you: () => ({
          put_off: [], waiting_total: 0, revision: 1,
          items: [{
            kind: 'question', id: 'Harbor-7Qy', title: 'Pick a berth', issue_type: 'task', status: 'open', assignee: null, priority: 1,
            since: '2026-12-01T00:00:00Z', holds: 0, text: 'Which berth?', reason: null, circle: [], finished_children: 0,
          }],
        }),
      },
    })
    await click(find('button', 'Open issue'))
    expectOpen(app, 'Harbor-7Qy')
  })

  it('works from a list row: click previews, double click and Enter pin', async () => {
    const app = await renderApp()
    await click(row(SCHEDULER))
    await click(row(REPORT))
    expectOpen(app, REPORT)
    const leaf = () => {
      const { root } = app.workspace()
      if (root.kind !== 'leaf') throw new Error('expected one pane')
      return root
    }
    expect(leaf().tabs.map(t => t.id)).toEqual([REPORT])

    await doubleClick(row(REPORT))
    // The next row is a workflow run, which has no tab of its own to open.
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: 'Enter', code: 'Enter' })
    expect(leaf().tabs).toHaveLength(2)
    expect(leaf().tabs.every(t => leaf().pinned[t.id])).toBe(true)
  })

  it('works from the reason under a ready row, and Back returns', async () => {
    const app = await renderApp({ hash: { view: 'ready', filters: {} } })
    await click(row(SCHEDULER))
    await click(find('button', /^Unblocks 2 issues/))
    await click(find('button', /Berth conflict report/, document.querySelector('[aria-label="Issues"]')!))
    expectOpen(app, REPORT)
    expect(currentHash().view).toBe('ready')
    await press({ key: 'Backspace', code: 'Backspace' }, document.body)
    expectOpen(app, SCHEDULER)
  })

  it('works from a node of the dependency graph, with breadcrumbs back', async () => {
    const app = await renderApp({ blocks: { [SCHEDULER]: [REPORT, IMPORTER], [REPORT]: ['harbor-jv4'] } })
    await click(row(SCHEDULER))
    const openGraph = async () => {
      await click(find('[role=tab]', /^Dependencies/))
      await settle(20)
    }
    await openGraph()
    await click(document.querySelector(`.react-flow__node[data-id="${REPORT}"] button`)!)
    expectOpen(app, REPORT)
    await openGraph()
    await click(document.querySelector('.react-flow__node[data-id="harbor-jv4"] button')!)
    expectOpen(app, 'harbor-jv4')

    const path = () => document.querySelector('[aria-label="Path to this issue"]')
    expect(path()!.querySelector('[aria-current]')!.textContent).toBe('Print berth plan')
    await click(find('button', /Dock scheduler/, path()!))
    expectOpen(app, SCHEDULER)
    expect(path()).toBeNull()
  })

  it('works from an OpenSpec change: card, epic pill, blocker, documents and import', async () => {
    const epic = { ...HARBOR.tasks.find(t => t.id === EPIC)!, labels: ['openspec:berths'] }
    const options = {
      hash: { view: 'changes' },
      tasks: HARBOR.tasks.map(t => t.id === EPIC ? epic : t),
      handlers: {
        ...changeHandlers,
        preview_import: () => ({
          epic: { id: EPIC, title: 'Berths', status: 'open', labels: [], waits_for: [] }, epic_title: 'OpenSpec: berths', labels: ['openspec:berths'],
          tasks: [{ line: 3, number: '1.1', text: 'Add berths', section: null, done: false, state: 'new', issues: [], new_title: null, after: [] }],
          removed: [], other: [], fingerprint: 'f',
        }),
        run_import: () => ({ epic_id: EPIC, epic_created: false, created: ['harbor-n1'], renamed: [], problems: [], undo: null }),
      },
    }
    const cases: Array<[() => Promise<unknown>, string]> = [
      [() => click(find('[role=button]', 'Open berths dashboard')), 'epic:berths'],
      [() => press({ key: 'Enter', code: 'Enter' }, find('[role=button]', 'Open berths dashboard')), 'epic:berths'],
      [() => click(find('button', /^imported/)), EPIC],
      [() => click(find('button', /^Blocked by tides/)), IMPORTER],
      [() => click(find('button', 'proposal')), 'doc:berths:proposal.md'],
      [() => click(find('button', 'spec: docking')), 'doc:berths:specs/docking/spec.md'],
      [async () => {
        await click(find('button', 'Import missing tasks'))
        await settle(20)
        await click(find('button', 'Create 1 issue'))
        await settle(20)
        await click(find('button', 'View epic'))
      }, EPIC],
    ]
    for (const [open, id] of cases) {
      const app = await renderApp(options)
      await open()
      expect(app.activeTab(), id).toBe(id)
      expect(currentHash().view, id).toBe('all')
      if (!id.includes(':')) expectOpen(app, id)
      await closeApp()
    }
  })

  it('works from the epic dashboard', async () => {
    const child = { ...HARBOR.tasks.find(t => t.id === REPORT)!, labels: ['openspec:berths'] }
    const tasks = [child, ...HARBOR.tasks.filter(t => t.id !== REPORT)]
    for (const [name, id] of [['View full graph', EPIC], [/Berth conflict report/, REPORT]] as const) {
      const app = await renderApp({ hash: { view: 'changes' }, handlers: changeHandlers, tasks })
      await click(find('[role=button]', 'Open berths dashboard'))
      await click(find('button', name, document.querySelector('[aria-label="Issues"]')!.parentElement!.nextElementSibling!.nextElementSibling!))
      expectOpen(app, id)
      await closeApp()
    }
  })

  it('works from the issues that touch a process', async () => {
    const app = await renderApp({
      hash: { view: 'processes', processId: 'proc-dock' },
      handlers: {
        get_gitnexus_status: () => ({
          state: 'fresh',
          repo_root: '/projects/harbor',
          worktree: false,
          indexed_at: '2026-12-23T08:00:00Z',
          commits_behind: 0,
          symbols: 320,
          flows: 1,
          analyzing: false,
          analyze_error: null,
        }),
        list_gitnexus_processes: () => [{ id: 'proc-dock', name: 'Dock', cluster: 'berths', entry_file: 'dock.rs', step_count: 1 }],
        get_gitnexus_process: () => ({
          id: 'proc-dock',
          name: 'Dock',
          cluster: 'berths',
          crosses_clusters: false,
          steps: [{ step: 1, symbol_id: 'fn:dock', symbol: 'dock', file: 'dock.rs', start_line: 1 }],
        }),
        find_issues_touching_process: () => [{ id: SCHEDULER, title: 'Dock scheduler', overlap_count: 2 }],
      },
    })
    await click(find('button', 'Find issues'))
    await click(find('button', /^Dock scheduler/))
    expectOpen(app, SCHEDULER)
  })

  it('works from a memory entry', async () => {
    const entry = { key: `issue:${SCHEDULER}|type:note`, namespace: 'default', updated_at: null }
    const app = await renderApp({
      hash: { view: 'memory' },
      handlers: { ruflo_version_probe: () => 'v3', ruflo_memory_list: () => [entry], ruflo_memory_text: () => 'Berths overlap' },
    })
    await click(find('ul[aria-label=Notes] button', /^Note/))
    await click(find('button', 'Open issue'))
    expectOpen(app, SCHEDULER)
  })

  it('works from a worker finding and from an id in health output', async () => {
    const chipId = 'HARBOR-9rw'
    const app = await renderApp({
      hash: { view: 'health' },
      tasks: [...HARBOR.tasks, { ...HARBOR.tasks[0], id: chipId }],
      handlers: {
        list_worker_findings: () => [{ issue_id: SCHEDULER, title: 'Overlap', worker: 'audit', priority: 0, status: 'open', notes_first_line: '', created_at: '2026-12-23T07:11:36Z' }],
        bd_doctor: () => { throw `Stale: ${chipId}` },
      },
    })
    await click(find('[role=tab]', 'Worker findings'))
    await click(find('button', new RegExp(`^${SCHEDULER}`)))
    expectOpen(app, SCHEDULER)

    await click(find('nav button', 'Health'))
    await click(find('[role=tab]', 'Checks'))
    await settle(20)
    await click(document.querySelector(`[title="Open ${chipId}"]`)!)
    expectOpen(app, chipId)
  })

  it('works from the issue that will resume a paused one', async () => {
    const paused = { ...HARBOR.tasks.find(t => t.id === REPORT)!, labels: ['openspec:berths', 'openspec:paused'] }
    const app = await renderApp({
      tasks: [paused, ...HARBOR.tasks.filter(t => t.id !== REPORT)],
      hash: { filters: {} },
      handlers: {
        ...changeHandlers,
        read_change_artifact: () => '',
        get_task: ({ issueId }) => issueId === REPORT
          ? { ...detailOf(paused), description: `Resolves: ${IMPORTER}` }
          : detailOf(HARBOR.tasks.find(t => t.id === issueId)!),
      },
    })
    await click(row(REPORT))
    if (!text().includes('Resolves: ')) await click(find('summary, button', /OpenSpec/, document.querySelector('[role=tabpanel]')!))
    await click(find('button', new RegExp(`^Resolves: ${IMPORTER}`)))
    expectOpen(app, IMPORTER)
    expect(document.querySelector('[aria-label="Path to this issue"]')).not.toBeNull()
  })
})

describe('the address bar', () => {
  it('opens its issue again at start', async () => {
    const app = await renderApp({ hash: { taskId: REPORT, filters: {} } })
    expectOpen(app, REPORT)
    await settle(30)
    expect(currentHash().taskId).toBe(REPORT)
  })

  it('follows the open issue without a write per key press', async () => {
    const app = await renderApp()
    // WebKit throws once a page writes its address 100 times in a few seconds, which
    // holding an arrow key does.
    const write = vi.spyOn(window.history, 'replaceState')
    const target = document.body
    vi.useFakeTimers()
    try {
      await act(async () => {
        for (let i = 0; i < 40; i++) {
          const key = i % 2 ? 'ArrowUp' : 'ArrowDown'
          target.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true, repeat: true }))
          vi.advanceTimersByTime(1)
        }
        vi.advanceTimersByTime(200)
      })
      expect(write.mock.calls.length).toBeLessThan(5)
      expect(currentHash().taskId).toBe(app.activeTab())
    } finally {
      vi.useRealTimers()
      write.mockRestore()
    }
  })

  it('goes back and forward between views', async () => {
    await renderApp()
    await click(find('nav button', 'Ready'))
    await click(find('nav button', 'Health'))
    expect(currentHash().view).toBe('health')
    window.history.back()
    await settle(20)
    expect(currentHash().view).toBe('ready')
    expect(document.querySelector('[aria-label="Issues"]')).not.toBeNull()
  })
})
