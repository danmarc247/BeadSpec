// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CityOverview, CitySummary, GasCityContext, GasCityList, SectionInfo } from '../../bindings'
import { HashStateProvider } from '../../contexts/HashStateContext'
import { parseOptions } from '../../demo/options'
import { createToolsHandlers } from '../../demo/tools'
import { useProjectStore } from '../../hooks/useProject'
import { useWorkspaceStore } from '../../stores/workspace'
import { findLeaf } from '../../utils/paneTree'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle, type as typeText, type IpcCall } from '../../test/renderApp'
import catalogue from '../../../src-tauri/src/cli/gc.json'
import running from './fixtures/running.json'
import stopped from './fixtures/stopped.json'
import { GasCityView } from './GasCityView'
import { RigBadge } from './RigBadge'
import { CITY_TABS } from './tabs'

type Answers = Record<string, unknown>
const CITY = '/work/demo-city'
const runningList = running.list_gas_cities as GasCityList

// The tabs strip uses Radix, which selects on mousedown.
async function openTab(name: string) {
  const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(el => el.textContent === name)
  if (!tab) throw new Error(`No tab ${name}`)
  tab.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
  await settle()
}

const text = () => document.body.textContent ?? ''
const hash = () => JSON.parse(decodeURIComponent(window.location.hash.slice(1))) as Record<string, unknown>

async function show(answers: Answers, state: Record<string, unknown> = { view: 'gascity' }): Promise<IpcCall[]> {
  window.location.hash = encodeURIComponent(JSON.stringify(state))
  const store: Record<string, (args: Record<string, unknown>) => unknown> = {
    'plugin:store|load': () => 1,
    'plugin:store|set': () => null,
    'plugin:store|save': () => null,
    'plugin:event|emit_to': () => null,
    disconnect_project: () => null,
    get_workspace_context: () => null,
    connect_project: ({ projectPath }) => ({ project_path: projectPath, project_id: 'id', name: 'x', prefix: 'x', compatible: true, schema_message: '' }),
  }
  for (const [command, answer] of Object.entries(answers)) {
    store[command] = args => typeof answer === 'function' ? (answer as (args: unknown) => unknown)(args) : answer
  }
  const calls = mockCommands(store)
  await renderApp(<HashStateProvider><RigBadge /><GasCityView /></HashStateProvider>)
  await settle()
  return calls
}

const gasCalls = (calls: IpcCall[]) => calls.filter(call => /city|cities/.test(call.command))

beforeEach(() => {
  // jsdom has no layout; Radix popovers observe sizes.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver
  useProjectStore.setState({ activeProject: '/work/alpha', activeProjectId: 'alpha', connecting: null })
  useWorkspaceStore.getState().resetAll()
})

afterEach(async () => {
  await cleanupApps()
  vi.useRealTimers()
})

describe('a running city', () => {
  it('says what needs you, what is stuck and who works on what', async () => {
    const calls = await show(running)
    expect(text()).toContain('2 things need you, 1 agent is stuck')
    expect(text()).toContain('of 10, with built-in helpers')
    expect(text()).toContain('Need a decision')
    expect(text()).toContain('Rig beta is missing')
    expect(button('Open Refactor session store, al-di9')).toBeTruthy()
    // A person or an unknown name holds this one. It is not called stuck.
    expect(text()).toContain('worker-gone, not an agent of this city')
    // The recorded status was incomplete, and says so.
    expect(text()).toContain('Missing values are unknown and do not mean zero')
    for (const call of gasCalls(calls)) expect(call.args.loadDetails ?? false).toBe(false)
  })

  it('does not call it quiet when it could not read who works', async () => {
    const overview = running.get_city_overview
    await show({
      ...running,
      get_city_overview: { ...overview, needs_you: [], needs_you_total: 0, stuck: [], stuck_total: 0, working: overview.working.map(item => ({ ...item, live: null })) },
    })
    expect(overview.info.partial).toBe(true)
    expect(text()).toContain('demo-city is running')
    expect(text()).toContain('Nothing found, but not everything could be read.')
    expect(text()).not.toMatch(/All quiet|no agent has a bead|Nothing is waiting|Nothing looks stuck/)
  })

  it('lists what was finished in the last hours, and counts it per rig', async () => {
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
    const event = (kind: string, minutes: number, id: string, rig: string) => ({
      key: `${kind}-${id}`, city: null, at: ago(minutes), kind, actor: null, subject: id, detail: null, failure: false,
      bead: { id, title: `Title of ${id}`, status: 'closed', issue_type: 'task', rig, project_path: null },
    })
    const events = [event('bead.closed', 10, 'al-1', 'alpha'), event('bead.closed', 70, 'al-2', 'alpha'), event('bead.created', 80, 'al-3', 'alpha'), event('bead.closed', 3000, 'al-4', 'alpha')]
    await show({ ...running, list_city_activity: { ...running.list_city_activity, events } })
    expect(text()).toContain('Title of al-1')
    expect(text()).toContain('Title of al-2')
    expect(text()).not.toMatch(/Title of al-[34]/)
    expect(document.querySelector('[data-tour="gas-city-map"]')?.textContent).toContain('2 finished')
    expect(document.querySelector('[aria-label="2 finished in the last 12 hours, by hour: 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1"]')).toBeTruthy()
    await click(button(/^Beads finished/))
    expect(hash().gasCityTab).toBe('activity')
  })

  it('does not call an unreadable log a quiet one', async () => {
    const { info } = running.list_city_activity
    await show({ ...running, list_city_activity: { ...running.list_city_activity, events: [], info: { ...info, partial: true } } })
    expect(text()).toContain('The activity could not be read.')
    expect(text()).not.toContain('No bead was closed')
  })

  it('names the causes when a worker does not start on its task', async () => {
    const overview = running.get_city_overview
    const worker = { problem: 'idle', agent: 'alpha/worker', stops: 0, waiting: 0, provider: 'Claude Code', is_codex: false, model: null, sandboxed: null, evidence: [] }
    const problem = { ...overview.stuck[0], kind: 'worker', title: 'al-t1d is not picked up', target: 'dc-wisp-rf78', worker }
    await show({ ...running, get_city_overview: { ...overview, needs_you: [], needs_you_total: 0, working: [], stuck: [problem], stuck_total: 1, info: { ...overview.info, partial: false } } })
    expect(text()).toContain('al-t1d is not picked up')
    expect(text()).toContain('Gas City does not report a reason.')
    expect(text()).toContain('session peek dc-wisp-rf78')
    expect(text()).not.toMatch(/All quiet|Codex sandbox/)
  })

  it('lists the same mail once', async () => {
    const [first, ...others] = running.list_city_mail.messages
    const again = [1, 2].map(n => ({ ...first, body: `Earlier ${n}`, created_at: `2026-12-23T0${n}:00:00Z`, bead: { ...first.bead, id: `again-${n}` } }))
    await show({ ...running, list_city_mail: { ...running.list_city_mail, messages: [first, ...others, ...again] } }, { view: 'gascity', gasCityTab: 'mail' })
    expect(document.querySelectorAll('[aria-label="Messages"] li')).toHaveLength(2)
    expect(text()).toContain('mayor to you, 3 times')
    expect(text()).toContain('Earlier 1')
    expect(button('Mark all 3 as read')).toBeTruthy()
  })

  it.each([
    ['Agents', ['worker-1', 'Stuck', 'Up to 2 sessions at once', 'built-in helpers']],
    ['Rigs', ['3 of 3', 'The folder is missing', 'Open now']],
    ['Convoys', ['Login sprint', 'Work on al-ss7']],
    ['Orders', ['Say hello every minute', 'Every minute', 'orders from packs']],
    ['Mail', ['For you (2 unread)', 'Another', 'Reply to mayor']],
    ['Activity', ['alpha/worker-1 started', 'Show housekeeping']],
    ['What is Gas City?', ['How the parts fit together', 'Words you will see']],
  ])('shows the %s tab', async (tab, expected) => {
    await show(running)
    await openTab(tab)
    for (const part of expected) expect(text()).toContain(part)
    expect(hash().gasCityTab).toBe(CITY_TABS.find(({ label }) => label === tab)!.id)
  })

  it('reads the beads of a convoy only when it is opened', async () => {
    const calls = await show(running, { view: 'gascity', gasCityTab: 'convoys' })
    expect(calls.some(call => call.command === 'get_city_convoy')).toBe(false)
    await click(button(/^Login sprint.*al-adz/))
    expect(calls.find(call => call.command === 'get_city_convoy')?.args).toMatchObject({ cityPath: CITY, convoyId: 'al-adz' })
    expect(text()).toContain('Fix login redirect')
    expect(text()).toContain('Done')
  })

  it('opens a bead of the open project without switching', async () => {
    const calls = await show(running)
    await click(button('Open Refactor session store, al-di9'))
    expect(calls.some(call => call.command === 'connect_project')).toBe(false)
    expect(hash().view).toBe('all')
    const { root, activePaneId } = useWorkspaceStore.getState()
    expect(findLeaf(root, activePaneId)?.activeTabId).toBe('al-di9')
  })

  it('switches to the rig first when the bead is in another project', async () => {
    useProjectStore.setState({ activeProject: '/work/elsewhere' })
    const outside: GasCityContext = { project_path: '/work/elsewhere', remote: false, role: 'none', matches: [], problems: [] }
    const calls = await show({ ...running, get_gas_city_context: outside })
    await click(button('Open Refactor session store, al-di9 in project alpha'))
    expect(calls.find(call => call.command === 'connect_project')?.args).toEqual({ projectPath: '/work/alpha' })
    expect(useProjectStore.getState().activeProject).toBe('/work/alpha')
    const { root, activePaneId } = useWorkspaceStore.getState()
    expect(findLeaf(root, activePaneId)?.activeTabId).toBe('al-di9')
  })

  it('lists orders before their slow last results, and reports failed ones', async () => {
    const orders = running.list_city_orders
    const failing = { ...orders, orders: orders.orders.map(order => order.name === 'hello' ? { ...order, last_outcome: 'failed' } : order) }
    const quick = { ...orders, orders: orders.orders.map(order => ({ ...order, last_outcome: null, last_run: null, due: null })) }
    let finish = () => {}
    const slow = new Promise(resolve => { finish = () => resolve(failing) })
    await show({ ...running, list_city_orders: ({ results }: { results: boolean }) => results ? slow : quick })
    expect(text()).toContain('2 things need you')
    await openTab('Orders')
    expect(text()).toContain('Say hello every minute')
    expect(text()).toContain('Asking Gas City for the last results')
    finish()
    await settle()
    expect(text()).not.toContain('Asking Gas City')
    expect(text()).toContain('gc --city /work/demo-city order history hello')
    await openTab('Overview')
    expect(text()).toContain('Order hello did not succeed')
  })

  it('refreshes once a minute, and only the tab on screen', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] })
    window.location.hash = encodeURIComponent(JSON.stringify({ view: 'gascity', gasCityTab: 'orders' }))
    const calls = mockCommands(Object.fromEntries(Object.entries(running).map(([command, answer]) => [command, () => answer])))
    await renderApp(<HashStateProvider><GasCityView /></HashStateProvider>)
    await vi.advanceTimersByTimeAsync(100)
    calls.length = 0
    await vi.advanceTimersByTimeAsync(50_000)
    expect(calls).toEqual([])
    await vi.advanceTimersByTimeAsync(20_000)
    expect(calls.map(call => call.command).sort()).toEqual(['list_city_orders', 'list_gas_cities'])
    expect(calls.find(call => call.command === 'list_city_orders')?.args.results).toBe(true)
  })

  it('explains a word where it appears', async () => {
    await show(running, { view: 'gascity', gasCityTab: 'agents' })
    await click(button('session: what does it mean?'))
    expect(text()).toContain('One running copy of an agent, in its own terminal')
    await click(button('All Gas City words'))
    expect(hash().gasCityTab).toBe('about')
  })
})

describe('a city that is not running', () => {
  it('starts nothing until the user agrees, and says what that starts', async () => {
    const calls = await show({
      ...stopped,
      get_city_overview: ({ loadDetails }: { loadDetails: boolean }) => loadDetails
        ? { ...running.get_city_overview, needs_you: [], needs_you_total: 0, unread_mail: 0, stuck: [], stuck_total: 0, info: { ...stopped.get_city_overview.info, needs_details: false, source: 'cli' } }
        : stopped.get_city_overview,
    })
    expect(text()).toContain('Gas City is not running')
    expect(button('Start city…')).toBeTruthy()
    expect(text()).toContain('This starts the city’s database, about 200 MB of memory.')
    expect(text()).not.toMatch(/Unknown|Nothing is waiting|Nothing looks stuck/)
    expect(text()).toContain('Rig beta is missing')
    for (const tab of CITY_TABS.filter(({ chat }) => !chat)) await openTab(tab.label)
    expect(gasCalls(calls).filter(call => call.args.loadDetails === true)).toEqual([])
    expect(text()).not.toContain('Beads finished')

    await openTab('Convoys')
    expect(text()).toContain('the databases of the city and its 2 rigs')
    await openTab('Overview')
    await click(button('Load the overview'))
    expect(calls.filter(call => call.args.loadDetails === true).map(call => call.command)).toContain('get_city_overview')
    expect(findButton('Load the overview')).toBeUndefined()
    // Claims, runs and orders are only read while the city runs.
    expect(text()).toContain('No unread mail for you.')
    expect(text()).toContain('No rig is missing. The rest is only checked while the city runs.')
    // That answer covers the city's database, not those of the rigs.
    await openTab('Convoys')
    expect(calls.some(call => call.command === 'list_city_convoys' && call.args.loadDetails === true)).toBe(false)
    expect(button('Load convoys')).toBeTruthy()
  })

  it('still shows what the files say', async () => {
    await show(stopped, { view: 'gascity', gasCityTab: 'orders' })
    expect(text()).toContain('Say hello every minute')
    expect(text()).toContain('Last run not known')
    await openTab('Agents')
    expect(text()).toContain('State not known')
    await openTab('Rigs')
    expect(text()).toContain('Not known')
  })
})

describe('other situations', () => {
  const none: GasCityList = { ...runningList, cities: [] }
  const withState = (state: CitySummary['state'], path = CITY): GasCityList => ({
    ...runningList,
    supervisor: { running: null, version: null, dashboard_url: null },
    cities: [{ ...runningList.cities[0], state, path }],
  })
  const info = (state: CitySummary['state']): SectionInfo => ({ ...(stopped.get_city_overview.info as SectionInfo), state })

  it('explains Gas City and how to install it when gc is missing', async () => {
    const tools = createToolsHandlers(parseOptions(new URLSearchParams({ gascity: 'not-installed' }))).inspectTools(null, 'known')
    await show({ ...running, inspect_tools: tools, list_gas_cities: { ...none, gc: { found: false, path: null, version: null, note: '/usr/bin/gc did not answer as Gas City. Graphviz has a tool with the same name.' } } })
    expect(text()).toContain('Gas City is not installed')
    expect(text()).toContain('brew install gascity')
    expect(text()).toContain('Graphviz')
    expect(text()).toContain('What happens with a task')
  })

  it('shows how to create a city when there is none', async () => {
    await show({ ...running, list_gas_cities: none })
    expect(document.querySelector('[data-tour="gas-city"]')).toBeTruthy()
    expect(text()).toContain('You have no city yet')
    expect(findButton('Create a city…')).toBeTruthy()
    expect(findButton('Add an existing city…')).toBeTruthy()
    expect(text()).toContain('Register open project')
  })

  it.each([
    ['stopped', 'This city is off'],
    ['starting', 'The city is starting'],
    ['api_unreachable', 'Gas City runs, but does not answer'],
  ] as const)('explains the state %s', async (state, expected) => {
    await show({ ...stopped, list_gas_cities: withState(state), get_city_overview: { ...stopped.get_city_overview, info: info(state) } })
    expect(text()).toContain(expected)
    expect(findButton('Open dashboard')).toBeUndefined()
  })

  it('forgets a city whose folder is gone, after a question', async () => {
    const calls = await show({
      ...stopped, list_gas_cities: withState('missing'), get_city_overview: { ...stopped.get_city_overview, info: info('missing') },
      list_cli_commands: catalogue,
      preview_cli_command: { command: 'gc unregister /work/demo-city', folder: '/work/alpha', host: null, risk: 'destructive', mode: 'run', asks: true, notes: [], token: 't' },
      run_cli_command: { end: 'finished', exit_code: 0, output: 'Unregistered', truncated: false },
    })
    await click(button('Forget… (demo-city)'))
    await settle()
    expect(calls.find(call => call.command === 'preview_cli_command')?.args.request).toMatchObject({ command: ['unregister'], args: [['/work/demo-city']], project_path: '/work/alpha' })
    expect(text()).toContain('The folder, its issues and its settings stay.')
    expect(calls.some(call => call.command === 'run_cli_command')).toBe(false)
    await click(button('Run command'))
    await settle()
    expect(calls.some(call => call.command === 'run_cli_command')).toBe(true)
  })

  const noGc = { found: false, path: null, version: null, note: 'gc: command not found' }

  it.each([['supervisor_off', CITY], ['remote', 'ssh://dev@host/srv/city']] as const)('offers no gc action when gc is missing and the city is %s', async (state, path) => {
    const tools = createToolsHandlers(parseOptions(new URLSearchParams({ gascity: 'not-installed' }))).inspectTools(path, 'known')
    const calls = await show({ ...stopped, inspect_tools: tools, list_gas_cities: { ...withState(state, path), gc: noGc }, get_city_overview: { ...stopped.get_city_overview, info: info(state) } })
    expect(text()).toContain('BeadSpec+ cannot find gc')
    expect(text()).toContain('brew install gascity')
    expect(calls.find(call => call.command === 'inspect_tools')?.args).toEqual({ targetPath: path, check: 'known' })
    expect(text()).toContain('gc: command not found')
    expect(text()).not.toContain('gc start')
    expect(findButton('Load the overview')).toBeUndefined()
    // The files still say who belongs to the city.
    expect(text()).toContain('4 agents set up')
  })

  it('does not call a broken list of cities empty', async () => {
    await show({ ...running, list_gas_cities: { ...none, problems: ['Could not read cities.toml: it is not valid TOML'] } })
    expect(text()).toContain('Could not read cities.toml')
    expect(text()).not.toContain('You have no city yet')
  })

  it('shows why a city does not start', async () => {
    const overview = { ...stopped.get_city_overview, info: { ...info('stopped'), problems: ['city.toml: unknown provider'] } }
    await show({ ...stopped, list_gas_cities: withState('stopped'), get_city_overview: overview })
    expect(text()).toContain('city.toml: unknown provider')
  })

  it('does not call an unreadable log empty', async () => {
    const activity = { events: [], hidden: 0, truncated: false, info: { ...info('stopped'), needs_details: false, partial: true, problems: ['Permission denied'] } }
    await show({ ...stopped, list_gas_cities: withState('stopped'), list_city_activity: activity }, { view: 'gascity', gasCityTab: 'activity' })
    expect(text()).toContain('The activity could not be read.')
    expect(text()).not.toContain('Nothing has happened')
  })

  it('does not offer to load a city that is starting', async () => {
    await show({ ...stopped, list_gas_cities: withState('starting'), get_city_overview: { ...stopped.get_city_overview, info: info('starting') } })
    expect(findButton('Load the overview')).toBeUndefined()
  })

  it('shows distribution-specific guidance for an empty WSL registry', async () => {
    useProjectStore.setState({ activeProject: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\shop' })
    await show({ ...running, list_gas_cities: { ...none, gc: noGc } })
    expect(text()).toContain('No city found in this distribution')
    expect(text()).not.toContain('Gas City is not installed')
  })

  it('asks again before it loads a city that ran in the meantime', async () => {
    let state: CitySummary['state'] = 'supervisor_off'
    const calls = await show({
      ...running,
      list_gas_cities: () => withState(state),
      get_city_overview: () => state === 'running' ? running.get_city_overview : { ...stopped.get_city_overview, info: info(state) },
    })
    await click(button('Load the overview'))
    for (const next of ['running', 'supervisor_off'] as const) {
      state = next
      calls.length = 0
      await click(button('Refresh'))
      await settle()
    }
    expect(calls.filter(call => call.args.loadDetails === true)).toEqual([])
    expect(button('Load the overview')).toBeTruthy()
  })

  it('looks again at once when a part says that the city stopped', async () => {
    let state: CitySummary['state'] = 'running'
    await show({
      ...stopped,
      list_gas_cities: () => {
        const answer = withState(state)
        state = 'supervisor_off'
        return answer
      },
    })
    expect(text()).toContain('Gas City is not running')
    expect(button('Load the overview')).toBeTruthy()
  })

  it('says what does not work for a city on another computer', async () => {
    const remote = 'ssh://dev@host:2222/srv/city'
    await show({ ...stopped, list_gas_cities: withState('remote', remote), get_city_overview: { ...stopped.get_city_overview, info: info('remote') } })
    expect(text()).toContain('This city is on dev@host:2222')
    expect(text()).toContain('only work on the computer itself')
    // Reading its files does not tell whether it runs.
    expect(text()).toContain('4 agents set up')
    expect(text()).not.toContain('none running')
    expect(button('Load the overview')).toBeTruthy()
  })

  it('counts the running agents of a city on another computer once they are read', async () => {
    const remote = 'ssh://dev@host:2222/srv/city'
    const overview = { ...running.get_city_overview, stuck: [], stuck_total: 0, info: { ...info('remote'), needs_details: false, source: 'cli' } }
    await show({ ...running, list_gas_cities: withState('remote', remote), get_city_overview: overview })
    expect(text()).toContain('5 agents set up, 7 running with the built-in helpers')
    expect(text()).toContain('No rig is missing. The rest cannot be checked from this computer.')
  })

  it('lets the user choose when the project is in two cities', async () => {
    const second = { ...runningList.cities[0], name: 'night-city', path: '/work/night-city' }
    await show({
      ...running,
      list_gas_cities: { ...runningList, cities: [...runningList.cities, second] },
      get_gas_city_context: {
        ...running.get_gas_city_context,
        matches: [...running.get_gas_city_context.matches, { city_name: 'night-city', city_path: '/work/night-city', rig_name: 'alpha', registered: true }],
      },
    })
    expect(button('Rig of demo-city and 1 more')).toBeTruthy()
    expect(document.querySelector<HTMLSelectElement>('select[aria-label="City"]')?.value).toBe(CITY)
    await click(button('night-city'))
    expect(hash().gasCity).toBe('/work/night-city')
  })

  it('reports a failed lookup and a failed part with a way to retry', async () => {
    let fail = true
    const overview = running.get_city_overview as unknown as CityOverview
    await show({ ...running, get_city_overview: () => { if (fail) throw 'store is locked'; return overview } })
    expect(text()).toContain('Could not read the overview')
    expect(text()).toContain('store is locked')
    fail = false
    await click(button('Try again'))
    expect(text()).toContain('Needs you')
  })
})

describe('the badge on a rig', () => {
  it('opens the city, and is absent on other projects', async () => {
    await show(running, { view: 'all' })
    await click(button('Rig of demo-city'))
    expect(hash()).toMatchObject({ view: 'gascity', gasCity: CITY })
    await cleanupApps()
    await show({ ...running, get_gas_city_context: { project_path: '/x', remote: false, role: 'none', matches: [], problems: [] } })
    expect(findButton(/^Rig of/)).toBeUndefined()
    expect(text()).toContain('The open project is not part of this city.')
  })
})

it('loads one report at a time and requires confirmation before a service restart', async () => {
  const calls = await show({
    ...running,
    read_city_report: ({ report }: { report: string }) => ({
      info: running.list_city_mail.info, truncated: false,
      rows: [{ cells: report === 'services' ? [['service_name', 'mailbox'], ['state', 'running']] : [['city', 'demo-city']] }],
    }),
    run_city_operation: null,
  })
  expect(calls.some(call => call.command === 'read_city_report')).toBe(false)
  await openTab('Health')
  await click(button('Services'))
  expect(text()).toContain('mailbox')
  await click(button('Restart service…'))
  expect(calls.some(call => call.command === 'run_city_operation')).toBe(false)
  await click(button('Confirm restart service'))
  expect(calls.filter(call => call.command === 'run_city_operation').map(call => call.args))
    .toEqual([{ cityPath: CITY, action: 'restart_service', id: 'mailbox', value: '' }])
})

it('does not request new reports or start processes for an offline city', async () => {
  const calls = await show(stopped)
  await openTab('Waits & loops')
  expect(text()).toContain('can be read from a running city')
  await openTab('Health')
  expect(text()).toContain('the checks can start its databases')
  await click(button('Readiness'))
  expect(text()).toContain('Connect to a running local city')
  expect(calls.filter(call => /read_city_report|check_city|read_city_trace|run_cli_command/.test(call.command))).toEqual([])
})

it('reviews custom provider commands and environment before saving', async () => {
  const calls = await show({
    ...running, configure_city_provider: null, check_city_providers: [], list_city_providers: { info: running.list_city_mail.info, providers: [] },
    read_city_report: { info: running.list_city_mail.info, truncated: false, rows: [] },
  })
  await openTab('Health')
  await click(button('Providers'))
  await click(button('New custom provider…'))
  const field = (label: string) => [...document.querySelectorAll('label')].find(el => el.textContent?.startsWith(label))!.control as HTMLInputElement
  await typeText(field('Provider name'), 'reviewer')
  await typeText(field('Executable'), '/opt/agent')
  await typeText(field('Environment (one'), 'MODE=review')
  await click(button('Review launch settings'))
  expect(calls.some(c => c.command === 'configure_city_provider')).toBe(false)
  await click(button('Confirm launch settings'))
  expect(calls.find(c => c.command === 'configure_city_provider')?.args).toMatchObject({
    cityPath: CITY, name: 'reviewer', create: true, settings: { command: '/opt/agent', env: { MODE: 'review' } },
  })
})

it('offers a single confirmed repair per actionable GitHub monitor', async () => {
  const calls = await show({
    ...running, run_city_operation: null,
    read_city_report: { info: running.list_city_mail.info, truncated: false,
      rows: ['A', 'B'].map(title => ({ cells: [['title', title], ['monitor', 'checks'], ['actionable', 'Yes']] })) },
  })
  await openTab('Health')
  await click(button('GitHub PR monitors'))
  await click(button('Create repair beads for monitor…'))
  expect(calls.some(c => c.command === 'run_city_operation')).toBe(false)
  await click(button('Confirm create repair beads for monitor'))
  expect(calls.find(c => c.command === 'run_city_operation')?.args).toMatchObject({ action: 'repair_monitor', id: 'checks' })
})
