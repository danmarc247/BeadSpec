// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { parseOptions } from '../../demo/options'
import { createToolsHandlers } from '../../demo/tools'
import { CODE_WORDS } from '../../lib/toolFacts/managerWords'
import { click, closeApp, find, renderApp, settle, text, type AppOptions } from '../../test/app'

afterEach(closeApp)

const NOTHING = { has_beads: false, has_openspec: false, has_gas_city: false, has_gitnexus: false, has_git: true, detected_trackers: [] }
const MANAGER = { preset: 'pm', role: 'manager', enableGitCodeViews: false } as const
const noTools = createToolsHandlers(parseOptions(new URLSearchParams({ tools: 'missing', gascity: 'not-installed' })))
const allTools = createToolsHandlers(parseOptions(new URLSearchParams()))
const noCity = { cities: [], gc: { found: false, path: null, version: null, note: null }, supervisor: { running: null, version: null, dashboard_url: null }, problems: [], truncated: false }

const handlers = (more: AppOptions['handlers'] = {}): AppOptions['handlers'] => ({
  detect_project_capabilities: () => NOTHING,
  inspect_tools: ({ targetPath }) => noTools.inspectTools(targetPath === null ? null : String(targetPath), 'known'),
  list_gas_cities: () => noCity,
  get_gitnexus_status: () => ({ project_path: '/projects/harbor', repo_root: '/projects/harbor', state: 'not_installed', indexed_at: null, commits_behind: null, worktree: false, analyzing: false, analyzing_seconds: null, analyze_error: null, files: 12 }),
  ruflo_version_probe: () => { throw 'ruflo CLI not found' },
  list_session_snapshots: () => { throw 'ruflo CLI not found' },
  ...more,
})
const page = () => {
  const article = document.querySelector<HTMLElement>('article[aria-labelledby^=setup-]')
  if (!article) throw new Error(`No setup page in: ${text().slice(0, 500)}`)
  return article
}
const headings = () => [...page().querySelectorAll('h3')].map(heading => heading.textContent)
const open = (hash: object, more: Partial<AppOptions> = {}) => renderApp({ hash, handlers: handlers(), ...more })

const VIEWS = [
  ['changes', 'OpenSpec is not set up in this project', 'npm install -g @fission-ai/openspec@latest', 'openspec init /projects/harbor'],
  ['gascity', 'Gas City is not installed', 'brew install gascity', 'gc --city ~/my-city rig add /projects/harbor'],
  ['processes', 'GitNexus is not installed', 'npm install -g gitnexus@latest', 'Index this project'],
  ['memory', 'Ruflo is not installed', 'npm install -g ruflo@latest', 'ruflo memory store'],
  ['all', 'Beads is not set up in this project', 'brew install beads', 'Set up Beads'],
  ['ready', 'Beads is not set up in this project', 'brew install beads', 'Set up Beads'],
] as const

describe('the setup page', () => {
  it.each(VIEWS)('has the same order in %s, with the commands for the project', async (view, title, install, next) => {
    await open({ view })
    expect(page().querySelector('h2')!.textContent).toContain(title)
    expect(page().querySelector('h2')!.textContent).toContain(view === 'all' || view === 'ready' ? 'Needed for issues' : 'Optional')
    expect(headings()).toEqual(['Why it is useful', 'Set it up', 'What it changes', 'Read more'])
    expect(page().textContent).toContain(install)
    expect(page().textContent).toContain(next)
  })

  it.each(['changes', 'gascity', 'memory', 'all'])('has no code terms for a manager in %s, and keeps the commands folded', async view => {
    await open({ view }, { modules: MANAGER })
    const copy = page().cloneNode(true) as HTMLElement
    for (const command of copy.querySelectorAll('details')) command.remove()
    expect(copy.textContent).not.toMatch(CODE_WORDS)
    expect(copy.querySelector('code')).toBeNull()
  })

  it('shows the exact command again before it installs', async () => {
    const app = await open({ view: 'changes' }, {
      handlers: handlers({ inspect_tools: ({ targetPath }) => ({ ...noTools.inspectTools(String(targetPath), 'known'), read_only: false }), run_tool_action: () => { throw 'not run' } }),
    })
    await click(find('button', 'Install OpenSpec'))
    expect(app.calls.filter(call => call.command === 'run_tool_action')).toEqual([])
    await click(find('button', 'Run this command'))
    expect(app.calls.find(call => call.command === 'run_tool_action')?.args).toMatchObject({ confirmed: { tool_id: 'openspec', action: 'install', command: 'npm install -g @fission-ai/openspec@latest' } })
  })

  it.each([['changes', 'openspec'], ['gascity', 'gc'], ['processes', 'gitnexus'], ['memory', 'ruflo'], ['all', 'bd']])('shows the command of Tools & Updates in %s', async (view, id) => {
    const report = noTools.inspectTools('/projects/harbor', 'known')
    const command = `winget install --id Example.${id}`
    const tools = report.tools.map(tool => tool.id === id ? { ...tool, plans: { ...tool.plans, install: { ...tool.plans.install, supported: true, command_preview: command } } } : tool)
    await open({ view }, { handlers: handlers({ inspect_tools: () => ({ ...report, tools }) }) })
    expect(page().textContent).toContain(command)
  })

  it('opens Memory once Ruflo was installed from the page', async () => {
    let installed = false
    await open({ view: 'memory' }, {
      handlers: handlers({
        inspect_tools: () => ({ ...(installed ? allTools : noTools).inspectTools('/projects/harbor', 'known'), read_only: false }),
        ruflo_version_probe: () => { if (!installed) throw 'ruflo CLI not found'; return 'ruflo v3.88.1' },
        run_tool_action: () => {
          installed = true
          return { tool_id: 'ruflo', action: 'install', outcome: 'succeeded', message: 'Ruflo 3.88.1 is installed.', environment_label: 'This computer', command_preview: '', output: '', truncated: false }
        },
      }),
    })
    await click(find('button', 'Install Ruflo'))
    await click(find('button', 'Run this command'))
    await settle()
    expect(document.querySelector('article[aria-labelledby^=setup-]')).toBeNull()
  })

  it('keeps the result of an install when the next look fails', async () => {
    let isLost = false
    await open({ view: 'changes' }, {
      handlers: handlers({
        inspect_tools: () => { if (isLost) throw 'The connection was lost.'; return { ...noTools.inspectTools('/projects/harbor', 'known'), read_only: false } },
        run_tool_action: () => {
          isLost = true
          return { tool_id: 'openspec', action: 'install', outcome: 'failed', message: 'The command failed with exit code 1.', environment_label: 'This computer', command_preview: '', output: 'npm error', truncated: false }
        },
      }),
    })
    await click(find('button', 'Install OpenSpec'))
    await click(find('button', 'Run this command'))
    await settle()
    expect(page().textContent).toContain('The command failed with exit code 1.')
    expect(page().textContent).toContain('Could not look for the tools again')
  })

  it('ticks what is there', async () => {
    await open({ view: 'changes' }, { handlers: handlers({ inspect_tools: ({ targetPath }) => allTools.inspectTools(String(targetPath), 'known') }) })
    expect(page().textContent).toContain('OpenSpec is installed, version 2.4.1 (done)')
    expect(() => find('button', 'Install OpenSpec')).toThrow()
  })

  it('looks again after a step outside BeadSpec+', async () => {
    let found = NOTHING
    await open({ view: 'changes' }, { handlers: handlers({ detect_project_capabilities: () => found }) })
    await click(find('button', 'Look again'))
    expect(page().textContent).toContain('BeadSpec+ looked again.')
    found = { ...NOTHING, has_openspec: true }
    await click(find('button', 'Look again'))
    expect(document.querySelector('[data-tour=openspec-workspace]')).toBeTruthy()
  })

  it('opens the issues once Beads is set up', async () => {
    let found = NOTHING
    await open({ view: 'all' }, {
      handlers: handlers({
        detect_project_capabilities: () => found,
        inspect_tools: ({ targetPath }) => allTools.inspectTools(String(targetPath), 'known'),
        preview_beads_setup: ({ address }) => ({ address, environment_label: 'This computer', beads_installed: true, command_preview: 'bd init --prefix harbor', prefix: 'harbor', starts_git: false }),
        run_beads_setup: () => { found = { ...NOTHING, has_beads: true }; return { succeeded: true, message: '', output: '', truncated: false } },
      }),
    })
    expect(page().textContent).toContain('bd init --prefix harbor')
    await click(find('button', 'Set up Beads'))
    await click(find('button', 'Run this command'))
    await settle(5)
    expect(document.querySelector('[data-issue-row]')).toBeTruthy()
  })

  it('hides its tab', async () => {
    await open({ view: 'gascity' })
    await click(find('button', 'Hide this tab'))
    expect(document.querySelector('[data-tab="view.gascity"]')).toBeNull()
    expect(text()).toContain('“Gas City” is hidden')
  })
})

describe('the place of the project', () => {
  const at = (project: string) => ({ project, handlers: handlers({ connect_project: () => ({ project_path: project, project_id: 'p2', name: 'harbor', prefix: 'harbor', compatible: true, schema_message: '' }) }) })
  const WSL = '\\\\wsl.localhost\\Ubuntu\\home\\dev\\harbor'

  it('names the folder as WSL does', async () => {
    await open({ view: 'changes' }, at(WSL))
    expect(page().textContent).toContain('in a terminal inside WSL (Ubuntu)')
    expect(page().textContent).toContain('openspec init /home/dev/harbor')
  })

  it('names the folder as the SSH host does', async () => {
    await open({ view: 'changes' }, at('ssh://build-box/srv/harbor'))
    expect(page().textContent).toContain('in a terminal on build-box')
    expect(page().textContent).toContain('openspec init /srv/harbor')
  })

  it.each([
    ['memory', 'ssh://build-box/srv/harbor', 'Not available for SSH projects'],
  ])('gives no steps for %s where it cannot be used', async (view, project, title) => {
    await open({ view }, at(project))
    expect(page().querySelector('h2')!.textContent).toContain(title)
    expect(headings()).toEqual(['Why it is useful', 'Read more'])
  })

  it('has the steps for Gas City inside WSL, and says what BeadSpec+ cannot do there', async () => {
    await open({ view: 'gascity' }, at(WSL))
    expect(page().textContent).toContain('BeadSpec+ cannot show this city yet')
    expect(find('button', 'Install Gas City')).toBeTruthy()
    expect(page().textContent).toContain('gc --city ~/my-city rig add /home/dev/harbor')
  })

  it.each([['changes', WSL], ['memory', WSL], ['changes', 'ssh://build-box/srv/harbor']])('has no setting for the path of a program that is elsewhere: %s in %s', async (view, project) => {
    await open({ view }, at(project))
    expect(() => find('button', 'It is installed, but BeadSpec+ does not find it')).toThrow()
    expect(page().textContent).toContain('has to be on the PATH')
  })

  it('does not show the steps for Gas City on Windows while it looks for tools', async () => {
    const project = 'C:\\code\\harbor'
    await open({ view: 'gascity' }, { project, handlers: { ...at(project).handlers, inspect_tools: () => new Promise(() => {}) } })
    expect(page().textContent).not.toContain('gc init')
  })

  it('has no steps for Gas City on Windows, where it cannot run', async () => {
    const report = noTools.inspectTools(null, 'known')
    const reason = 'Gas City has no Windows version. Open a project that is inside WSL to install it there.'
    const tools = report.tools.map(tool => tool.id === 'gc' ? { ...tool, plans: { ...tool.plans, install: { ...tool.plans.install, supported: false, command_preview: '', notes: [reason] } } } : tool)
    await open({ view: 'gascity' }, { handlers: handlers({ inspect_tools: () => ({ ...report, os: 'windows', tools }) }) })
    expect(page().textContent).toContain('Open a project that is inside WSL.')
    expect(() => find('button', 'Install Gas City')).toThrow()
    expect(page().textContent).not.toContain('gc init')
    expect(headings()).toEqual(['Why it is useful', 'Read more'])
  })
})

describe('other places with a missing tool', () => {
  it('explains Ruflo for the sessions in Health', async () => {
    await open({ view: 'health', healthTab: 'sessions' }, { handlers: handlers({ detect_project_capabilities: () => ({ ...NOTHING, has_beads: true }) }) })
    expect(page().querySelector('h2')!.textContent).toContain('Ruflo is not installed')
  })

  it('says that the sessions of an SSH project cannot be read, and does not try', async () => {
    const project = 'ssh://build-box/srv/harbor'
    const app = await open({ view: 'health', healthTab: 'sessions' }, { project, handlers: handlers({
      connect_project: () => ({ project_path: project, project_id: 'p2', name: 'harbor', prefix: 'harbor', compatible: true, schema_message: '' }),
      detect_project_capabilities: () => ({ ...NOTHING, has_beads: true }),
    }) })
    expect(page().querySelector('h2')!.textContent).toContain('Not available for SSH projects')
    expect(app.calls.some(call => call.command === 'list_session_snapshots')).toBe(false)
  })

  it('finds Ruflo for the sessions when it looks again, and keeps the page meanwhile', async () => {
    let installed = false
    await open({ view: 'health', healthTab: 'sessions' }, { handlers: handlers({
      detect_project_capabilities: () => ({ ...NOTHING, has_beads: true }),
      list_session_snapshots: () => { if (!installed) throw 'ruflo CLI not found'; return [{ id: 's1', name: 'night-run', created_at: '2026-12-22T08:00:00Z', is_auto: false, metadata: null }] },
    }) })
    await click(find('button', 'Look again'))
    expect(page().textContent).toContain('BeadSpec+ looked again.')
    installed = true
    await click(find('button', 'Look again'))
    await settle()
    expect(document.querySelector('article[aria-labelledby^=setup-]')).toBeNull()
    expect(text()).toContain('night-run')
  })

  it('finds Ruflo for Memory when it looks again', async () => {
    let installed = false
    await open({ view: 'memory' }, { handlers: handlers({ ruflo_version_probe: () => { if (!installed) throw 'ruflo CLI not found'; return '3.0.0' } }) })
    await click(find('button', 'Look again'))
    expect(page().textContent).toContain('BeadSpec+ looked again.')
    installed = true
    await click(find('button', 'Look again'))
    expect(document.querySelector('article[aria-labelledby^=setup-]')).toBeNull()
  })

  it('leads to the connection of a tracker', async () => {
    await open({ view: 'tracker' }, {
      local: { 'beadspec:trackers': JSON.stringify({ '/projects/harbor': { enabled: true, tracker: 'linear', places: {} } }) },
      handlers: handlers({ detect_project_capabilities: () => ({ ...NOTHING, has_beads: true }), inspect_tracker_connection: () => ({ connection: null, host: '', credential: null, token_variable: 'X' }) }),
    })
    expect(page().querySelector('h2')!.textContent).toContain('Linear is not set up yet')
    expect(headings()).toEqual(['Why it is useful', 'Set it up', 'What it changes', 'Read more'])
  })
})
