// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { ChangeSummary, ProjectCapabilities, ReviewEntry } from '../../bindings'
import { HARBOR, click, closeApp, detailOf, find, focus, press, renderApp, row, rowIds, settle, text, type AppOptions } from '../../test/app'

afterEach(closeApp)

// Whole-app tests: a module that is off or absent shows nothing and asks the backend nothing.

const NOTHING: ProjectCapabilities = {
  has_beads: false, has_openspec: false, has_gas_city: false, has_gitnexus: false, has_git: false, detected_trackers: [],
}
const MANAGER = { enableGitCodeViews: false, preset: 'pm' } as const
const ISSUE = HARBOR.tasks.find(task => !task.is_system && task.status === 'open')!
const WORKSPACE = { branch: 'main', label_branch: 'branch:main', label_worktree: 'worktree:emb', label_repo: 'repo:emb' }

const CHANGE: ChangeSummary = {
  info: {
    name: 'berth-plan', slug: 'berth-plan', is_archived: false, has_proposal: true, has_design: false, has_tasks: true, task_files: ['tasks.md'],
    last_modified: '1766480000', specs: [],
  },
  tasks: { state: 'counted', done: 1, total: 2 },
  beads: { state: 'not_imported' },
}
const OVERVIEW = {
  pieces: [], shared: [], closed_plans: [], outside: { total: [], done: [] }, causes: [], causes_total: 0, due: [], active_items: [],
  notes: {}, items_error: null, plans_error: null, revision: 1, elapsed_ms: 1, transport: 'test',
}

const DOC = 'doc:berth-plan:proposal.md'
const withDocument = {
  workspace: {
    root: {
      kind: 'leaf', id: 'p1', activeTabId: DOC, pinned: { [DOC]: true },
      tabs: [{ kind: 'doc', id: DOC, change: 'berth-plan', artifact: 'proposal.md' }],
    },
    activePaneId: 'p1',
    recentlyClosed: [],
  },
}

const open = async (options: AppOptions) => {
  const app = await renderApp(options)
  const commands = () => new Set(app.calls.map(call => call.command).filter(command => !command.startsWith('plugin:')))
  return { ...app, commands }
}
const nav = () => [...document.querySelectorAll('nav[aria-label="Main views"] button')].map(button => button.textContent)
const matching = (commands: Set<string>, pattern: RegExp) => [...commands].filter(command => pattern.test(command))

describe('OpenSpec off', () => {
  const modules = { enableOpenSpec: false }

  it('hides documents that were left open, without reading them', async () => {
    const app = await open({ modules, stored: withDocument })
    expect(app.activeTab()).toBe(DOC)
    expect(text()).not.toContain('berth-plan')
    expect(text()).toContain('Where do you want to start?')
    expect(matching(app.commands(), /change|spec/)).toEqual([])
  })

  it('leaves plans out of Progress', async () => {
    const app = await open({ modules, hash: { view: 'progress' }, handlers: { get_progress_overview: () => OVERVIEW } })
    expect(app.calls.find(call => call.command === 'get_progress_overview')?.args).toMatchObject({ includePlans: false })
  })
})

describe('Gas City off', () => {
  it('does not look for cities when the project menu opens', async () => {
    const app = await open({ modules: { enableGasCity: false } })
    await click(find('button', /^Project: /))
    expect(find('button', '+ Add project…')).toBeTruthy()
    expect(matching(app.commands(), /cit(y|ies)/)).toEqual([])
  })
})

describe('Git and code views off', () => {
  it('asks neither git nor GitNexus about an open issue', async () => {
    const app = await open({
      modules: MANAGER,
      handlers: { get_task: () => ({ ...detailOf(ISSUE), description: 'Calls `reserveBerth()` in `BerthService`.' }) },
    })
    await click(row(ISSUE.id))
    expect(text()).toContain('reserveBerth')
    expect(matching(app.commands(), /git|symbol/)).toEqual([])
  })

  it('ignores filters and groups by branch, which could not be seen or removed', async () => {
    const tasks = HARBOR.tasks.map(task => ({ ...task, labels: [...task.labels, 'branch:main'] }))
    const hash = { filters: { branch: ['gone'] }, groupBy: 'label:branch' }
    await open({ modules: MANAGER, tasks, workspace: WORKSPACE, hash })
    expect(rowIds()).toContain(ISSUE.id)
    expect(text()).not.toMatch(/branch|worktree/i)
    await closeApp()
    await open({ tasks, workspace: WORKSPACE, hash })
    expect(rowIds()).toEqual([])
  })

  it('shows reviews without branches and pull requests', async () => {
    const review = (kind_raw: string, title: string): ReviewEntry => ({
      key: title, kind: 'CodeReview', kind_raw, branch: 'feat/berths', pr: '12', task_id: null, title, ts_epoch: null, body: '',
    })
    const handlers = { list_reviews: () => [review('code-review', 'Berth logic'), review('pr-review', 'Merge request')] }
    const hash = { view: 'health', healthTab: 'reviews' }
    await open({ modules: MANAGER, hash, handlers })
    expect(text()).toContain('Berth logic')
    expect(text()).not.toMatch(/feat\/berths|PR 12|Merge request/)
    await closeApp()
    await open({ hash, handlers })
    expect(text()).toMatch(/feat\/berths.*PR 12/)
  })

  it('asks Ruflo for nothing while that part is off, also when a link opens one of its tabs', async () => {
    for (const healthTab of ['sessions', 'reviews']) {
      const app = await open({ hash: { view: 'health', healthTab }, settings: { features: { openspec: true, ruflo: false } } })
      const tabs = [...document.querySelectorAll('[data-tab^="health."]')]
      expect(tabs.map(tab => tab.textContent)).toEqual(['Checks', 'Worker findings', 'Formulas'])
      expect(tabs[0].getAttribute('aria-selected')).toBe('true')
      expect(app.calls.map(call => call.command).filter(command => /ruflo|reviews|sessions?_snap/.test(command))).toEqual([])
      await closeApp()
    }
  })

  it('leaves GitNexus events out of Activity', async () => {
    const event = (source: string, summary: string) => ({
      id: summary, ts: new Date().toISOString(), kind: `${source}.update`, source, summary, detail: 'null', correlation_id: null,
    })
    const handlers = { list_recent_events: () => [event('bd', 'Berth closed'), event('gitnexus', 'Index refreshed')] }
    await open({ modules: MANAGER, hash: { view: 'activity' }, handlers })
    expect(text()).toContain('Berth closed')
    expect(text()).not.toMatch(/Index refreshed|GitNexus/)
  })

  it('does not mention GitNexus in Settings', async () => {
    await open({ modules: MANAGER })
    await click(find('button', 'Settings'))
    expect(find('[role=switch]', /Git/).getAttribute('aria-checked')).toBe('false')
    expect(text()).not.toMatch(/gitnexus/i)
  })
})

describe('project without Beads', () => {
  const handlers = {
    detect_project_capabilities: () => ({ ...NOTHING, has_openspec: true }),
    list_change_summaries: () => ({ revision: 0, beads_error: null, changes: [CHANGE] }),
    list_changes: () => [CHANGE.info],
    read_change_artifact: () => 'Clerks need fixed berths.',
  }

  it('opens plan documents and returns to the plans when they are closed', async () => {
    const app = await open({ handlers })
    expect(nav()).toEqual(['Needs you', 'All', 'Progress', 'Costs', 'OpenSpec', 'Activity', 'Memory', 'Gas City', 'Code flows'])
    await click(find('button', 'proposal'))
    expect(text()).toContain('Clerks need fixed berths.')
    expect(nav()).toContain('Documents')
    expect(document.querySelector('[aria-label="Issues"]')).toBeNull()
    await click(find('button', 'Close tab'))
    expect(nav()).not.toContain('Documents')
    expect(find('button', 'Review berth-plan')).toBeTruthy()
    expect(matching(app.commands(), /task|issue|bd_|beads|backend/)).toEqual([])
  })

  it('does not offer to import tasks into Beads', async () => {
    await open({ handlers })
    expect(text()).toContain('berth-plan')
    expect(text()).not.toMatch(/import|\bbeads\b/i)
  })
})

describe('start', () => {
  it('gives the issue list the width of the last session, and saves a new one', async () => {
    const { stored } = await renderApp({ stored: { 'pane-left-width': 42 } })
    const divider = find('[role=separator]', 'Width of the issue list')
    expect(divider.getAttribute('aria-valuenow')).toBe('42')
    await focus(divider)
    await press({ key: 'ArrowRight', code: 'ArrowRight' })
    expect(stored['pane-left-width']).toBe(47)
  })

  it('returns to the view of the last session while the project is still connecting', async () => {
    let connected = () => {}
    const connecting = new Promise<void>(resolve => { connected = resolve })
    await open({
      hash: { view: 'activity' },
      handlers: {
        connect_project: async () => {
          await connecting
          return { project_path: '/projects/harbor', project_id: 'p1', name: 'harbor', prefix: '', compatible: true, schema_message: '' }
        },
        list_recent_events: () => [],
      },
    })
    connected()
    await settle()
    expect(text()).toContain('No activity yet')
  })
})

describe('Settings', () => {
  it('says that the parts are not the usual ones when an older version had OpenSpec off', async () => {
    await open({ settings: { features: { openspec: false, ruflo: true } } })
    expect(nav()).not.toContain('OpenSpec')
    await press({ key: ',', ctrlKey: true })
    expect(find('[role=switch]', 'OpenSpec').getAttribute('aria-checked')).toBe('false')
    expect(text()).toContain('You changed some of the parts or tabs below.')
    await click(find('button', 'Use the usual ones again'))
    expect(find('[role=switch]', 'OpenSpec').getAttribute('aria-checked')).toBe('true')
    expect(text()).not.toContain('You changed some')
  })
})
