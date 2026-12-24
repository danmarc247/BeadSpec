import type {
  AgentRow, AgentState, AttentionItem, BeadLink, CityChange, CityEventRow, CityReminder, CityState, CitySummary, ConvoyRow, DispatchIssue, DispatchTarget,
  DoctorCheck, GasCityList, LeftOutReason, MailRow,
  OrderRow, RigRow, RunRow, SectionInfo, SessionRow, TraceRecord, WorkingItem,
} from '../bindings'
import { groupRepeated, timesText } from '../lib/gas-city/repeated'
import { createSessions } from './citySessions'
import { createCityWork } from './cityWork'
import { PROJECTS, PROJECT_PATH, REMOTE_PROJECT, hoursAgo } from './data'
import { createExternalChatHandlers } from './externalChat'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import { createPackHandlers } from './packs'
import { CHECKS, PROVIDERS } from './cityProviders'
import { publishHandlers } from './publish'
import type { DemoProject, DemoTask } from './project'

// An invented city, "port-city", that works on the demo projects.
export const CITY_NAME = 'port-city'
export const CITY_PATH = '/home/dev/port-city'
const RIGS = PROJECTS.map(({ name, project_path }) => ({ name, path: project_path, exists: true, has_beads: true }))
const minutesAgo = (minutes: number) => hoursAgo(minutes / 60)

const CONVOYS = [
  { id: 'harbor-cv1', title: 'Berth reservations', members: ['harbor-9k2.1', 'harbor-9k2.2', 'harbor-9k2.3', 'harbor-9k2.4', 'harbor-9k2.5'], hours: 30 },
  { id: 'harbor-cv2', title: 'Clearer messages for skippers', members: ['harbor-t1a', 'harbor-t3c', 'harbor-p5y'], hours: 5 },
  { id: 'harbor-cv3', title: 'Importer health', members: ['harbor-t2b', 'harbor-4fd'], hours: 2 },
]

type Agent = [name: string, rig: string | null, state: AgentState, provider: string, description: string | null, size: number | null, minutes: number]
const AGENTS: Agent[] = [
  ['harbor/coder-1', 'harbor', 'working', 'Claude Code', 'Writes code and tests for one bead at a time', 3, 1],
  ['harbor/coder-2', 'harbor', 'working', 'Claude Code', 'Writes code and tests for one bead at a time', 3, 34],
  ['harbor/coder-3', 'harbor', 'stopped', 'Claude Code', 'Writes code and tests for one bead at a time', 3, 0],
  ['harbor/reviewer', 'harbor', 'idle', 'Codex', 'Reads every change before it is merged', 1, 6],
  ['harbor/tester', 'harbor', 'idle', 'Codex', 'Tries out changes and writes missing tests', 1, 1],
  ['tidepool/coder-1', 'tidepool', 'idle', 'Codex', 'Writes code and tests for one bead at a time', 2, 12],
  ['tidepool/writer', 'tidepool', 'suspended', 'Claude Code', 'Keeps the user guide up to date', 1, 0],
  ['mayor', null, 'idle', 'Claude Code', 'Plans the work and hands it to other agents', 1, 3],
]
const HELPERS = ['control-dispatcher', 'harbor/control-dispatcher', 'tidepool/control-dispatcher', 'dog-1']

type Order = Pick<OrderRow, 'name' | 'description' | 'rig' | 'formula' | 'trigger' | 'when' | 'enabled'> & { hours: number; outcome: string }
const ORDERS: Order[] = [
  { name: 'nightly-tests', description: 'Run the slow tests and file a bead for each failure', rig: 'harbor', formula: 'nightly-tests', trigger: 'cron', when: '0 2 * * *', enabled: true, hours: 12, outcome: 'success' },
  { name: 'triage-new-bugs', description: 'Set a priority on new bugs', rig: 'harbor', formula: 'triage', trigger: 'event', when: 'bead.created', enabled: true, hours: 1.5, outcome: 'success' },
  { name: 'refresh-tide-tables', description: 'Fetch new tide tables', rig: 'tidepool', formula: null, trigger: 'cooldown', when: '6h', enabled: true, hours: 4, outcome: 'failed' },
  { name: 'weekly-dependency-check', description: 'Look for outdated packages', rig: 'tidepool', formula: 'dependency-check', trigger: 'cron', when: '0 9 * * 1', enabled: false, hours: 80, outcome: 'success' },
]
const PACK_ORDERS = ['beads-health', 'orphan-sweep', 'prune-branches', 'wisp-compact']

const MAIL: Array<Pick<MailRow, 'from' | 'to' | 'subject' | 'body' | 'read'> & { minutes: number }> = [
  { from: 'mayor', to: 'human', subject: 'Email or text message for skippers?', body: 'The reassignment notice can go out by email only, or by text message as well.\n\nText messages need a paid provider. Which one do you want?', read: false, minutes: 18 },
  ...[21, 26, 33].map(minutes => ({
    from: 'tidepool/coder-1', to: 'human', subject: 'BLOCKED: Cannot commit the tide table', read: false, minutes,
    body: 'The table is written and complete, but `git commit` fails: it cannot create `.git/index.lock` (Read-only file system). The bead stays open.',
  })),
  { from: 'harbor/reviewer', to: 'human', subject: 'Reservation migration is ready', body: 'I read the migration twice and ran it on a copy of the test data. No objections.', read: true, minutes: 190 },
  { from: 'mayor', to: 'harbor/coder-1', subject: 'Start with the email template', body: 'The berth number goes in the subject line. Leave the layout as it is.', read: true, minutes: 42 },
]

const EVENTS: Array<Pick<CityEventRow, 'kind' | 'actor' | 'subject' | 'detail'> & { minutes: number; bead?: string; failure?: boolean; routine?: boolean }> = [
  { minutes: 2, kind: 'bead.updated', actor: 'cache-reconcile', subject: 'harbor-t1a', detail: null, bead: 'harbor-t1a', routine: true },
  { minutes: 18, kind: 'mail.sent', actor: 'mayor', subject: 'human', detail: 'Email or text message for skippers?' },
  { minutes: 34, kind: 'session.woke', actor: 'gc', subject: 'harbor/coder-2', detail: null },
  { minutes: 40, kind: 'session.woke', actor: 'gc', subject: 'harbor/coder-1', detail: null },
  { minutes: 90, kind: 'order.completed', actor: 'controller', subject: 'triage-new-bugs', detail: null },
  { minutes: 95, kind: 'bead.created', actor: 'cache-reconcile', subject: 'harbor-t2b', detail: null, bead: 'harbor-t2b' },
  { minutes: 240, kind: 'order.failed', actor: 'controller', subject: 'refresh-tide-tables', detail: 'The tide service answered 503', failure: true },
  { minutes: 260, kind: 'bead.closed', actor: 'cache-reconcile', subject: 'harbor-9k2.1', detail: null, bead: 'harbor-9k2.1' },
  { minutes: 300, kind: 'session.stopped', actor: 'gc', subject: 'harbor/coder-3', detail: 'exited gracefully' },
  { minutes: 372, kind: 'controller.started', actor: 'gc', subject: null, detail: null },
]

const OTHER_CITY: CityEventRow = {
  key: 'lighthouse 12', city: 'lighthouse', at: minutesAgo(1), kind: 'session.woke', actor: 'gc', subject: 'lamp/keeper', detail: null, failure: false, bead: null,
}

const reminder = (id: string, agent: string, text: string, minutes: number): CityReminder => ({
  id, agent, text, state: 'waiting', session_id: null, created_at: minutesAgo(minutes), deliver_after: null, expires_at: null, attempts: 0, problem: null,
})
const REMINDERS: CityReminder[] = [
  { ...reminder('nudge-1', 'mayor', 'The harbor master answered. Read the mail before you plan on.', 50), state: 'failed', attempts: 3, problem: 'The session did not accept input' },
  reminder('nudge-2', 'harbor/coder-1', 'Leave the layout of the email as it is.', 4),
]

type GasCityHandlers = Pick<CommandHandlers,
  | 'getGasCityContext' | 'listGasCities' | 'getCityOverview' | 'listCityAgents' | 'listCityRigs' | 'listCityConvoys'
  | 'getCityConvoy' | 'listCityOrders' | 'listCityMail' | 'listCityActivity' | 'getCityUsage' | 'listCityRuns'
  | 'startCityLoop' | 'accessRemoteCity' | 'configureCityProvider' | 'sendCityFormula' | 'watchCityStream' | 'listRemoteCities' | 'readRemoteCity' | 'pauseRemoteCity' | 'listExternalChat' | 'readExternalMessages' | 'changeCityBinding' | 'changeExternalGroup' | 'readCityReport' | 'runCityOperation'
  | 'planCityDispatch' | 'getDispatchTargets' | 'createCityConvoy' | 'sendIssueToCity'
  | 'startCitySession' | 'listCityProviders' | 'checkCityProviders' | 'openProviderSignIn' | 'setProviderDefaults' | 'createCityAgent' | 'listCityReminders' | 'listSessionHelpers' | 'readSessionHelper' | 'cloneCityRig' | 'lookAtSession' | 'changeCity' | 'writeToSession' | 'sendCityMail' | 'replyToCityMail' | 'markCityMail' | 'powerCity'
  | 'runCityOrder' | 'lookAtRun' | 'inspectGasCityMachine' | 'checkCity' | 'readCityTrace'>
  & ReturnType<typeof createPackHandlers> & ReturnType<typeof createCityWork>
  & typeof publishHandlers

/** Mirrors left_out() in src-tauri/src/gascity/dispatch.rs. */
function leftOut(task: DemoTask | undefined, isGroup: boolean): LeftOutReason | null {
  if (!task) return 'missing'
  if (task.status === 'closed') return 'closed'
  if (isGroup || task.task_type === 'epic') return 'group'
  if (task.labels.includes('human')) return 'question'
  if (task.assignee || task.status === 'in_progress') return 'taken'
  if (task.status === 'deferred') return 'put_off'
  return task.status === 'open' ? null : 'blocked'
}

const RUN_STEPS = [
  { title: 'Write a test that fails', status: 'completed', agent: 'harbor/coder-1' },
  { title: 'Make it pass', status: 'completed', agent: 'harbor/coder-1' },
  { title: 'Run the whole suite', status: 'active', agent: 'harbor/coder-1' },
  { title: 'Read the change', status: 'pending', agent: null },
  { title: 'Merge it', status: 'pending', agent: null },
]

const DOCTOR_CHECKS: DoctorCheck[] = [
  { name: 'rig:tidepool:git', status: 'warning', message: 'The folder tidepool is not a Git repository.', hint: 'Run git init in the folder.', details: [] },
  { name: 'order-firing-staleness', status: 'warning', message: '1 order did not run when it was due.', hint: null, details: ['wisp-compact: last run 3 days ago'] },
  { name: 'city-config', status: 'ok', message: 'city.toml is valid.', hint: null, details: [] },
  { name: 'dolt-binary', status: 'ok', message: 'Dolt is installed.', hint: null, details: [] },
]

const TRACE: TraceRecord[] = [
  { at: minutesAgo(1), kind: 'template_tick_summary', agent: 'harbor/coder', session: null, reason: 'no_demand', outcome: 'no_change' },
  { at: minutesAgo(3), kind: 'decision', agent: 'harbor/tester', session: 'pc-harbor-tester', reason: 'wake', outcome: 'success' },
  { at: minutesAgo(6), kind: 'decision', agent: 'harbor/coder', session: 'pc-harbor-coder-2', reason: 'idle', outcome: 'deferred' },
]

/** Long enough to see that it is under way. */
const POWER_MS = 1_500

const SETTINGS: Record<string, Pick<DispatchTarget, 'permission_mode' | 'effort' | 'unrestricted'>> = {
  'Claude Code': { permission_mode: 'Bypass permissions', effort: 'Max', unrestricted: true },
  Codex: { permission_mode: 'Full auto (sandboxed)', effort: 'Extra High', unrestricted: false },
}

/** The Gas City commands, answered from the invented city above and the demo's issues. */
export function createGasCityHandlers(option: DemoOptions['gascity'], packs: DemoOptions['packs'], project: DemoProject): GasCityHandlers {
  const exists = option !== 'none' && option !== 'not-installed'
  let state: CityState = option === 'off' ? 'supervisor_off' : option === 'starting' ? 'starting' : 'running'
  let live = state === 'running'
  const city: CitySummary = { name: CITY_NAME, path: CITY_PATH, registered: true, state, rigs: RIGS }

  const bead = (id: string): BeadLink => {
    const task = project.tasks.get(id)
    return { id, title: task?.title ?? null, status: task?.status ?? null, issue_type: task?.task_type ?? null, rig: 'harbor', project_path: PROJECT_PATH }
  }
  /** As in the real backend: a city that is off answers from files until its details are requested. */
  const info = (path: string, loadDetails: boolean | 'files'): SectionInfo => {
    if (!exists || path !== CITY_PATH) fail(`No city at ${path}`)
    return {
      city_name: CITY_NAME, city_path: CITY_PATH, state, partial: false, problems: [],
      source: live ? 'api' : loadDetails === true ? 'cli' : 'files',
      needs_details: !live && loadDetails === false,
    }
  }
  const convoys = CONVOYS.map(convoy => ({ ...convoy, looks: 0 }))
  const sentTo = new Map<string, string>()
  const dispatchIssue = (id: string): DispatchIssue => {
    const task = project.tasks.get(id)
    const isGroup = [...project.tasks.values()].some(({ parent }) => parent === id)
    const reason = leftOut(task, isGroup)
    const before = task && !reason ? project.openBlockers(task) : []
    return {
      id, title: task?.title ?? id, status: task?.status ?? 'unknown', issue_type: task?.task_type ?? 'task', priority: task?.priority ?? 2,
      assignee: task?.assignee ?? null, state: reason ? 'left_out' : before.length > 0 ? 'waits' : 'ready', reason,
      waits_for: before.map(other => ({ id: other, title: project.get(other).title })), sent_to: sentTo.get(id) ?? null,
    }
  }
  const all = <T>(items: T[]) => ({ total: items.length, truncated: false })

  const sessions = createSessions()
  const paused = { city: false, rigs: new Set<string>(), agents: new Set(AGENTS.filter(([, , agentState]) => agentState === 'suspended').map(([name]) => name)) }
  const asleep = new Set<string>()
  const ordersOn = new Set(ORDERS.filter(({ enabled }) => enabled).map(({ name }) => name).concat(PACK_ORDERS))
  let runStatus = 'active'
  const ended = new Set<string>()
  const sessionId = (name: string) => `pc-${name.replace(/\W/g, '-')}`
  const poolOf = (name: string) => /-\d$/.test(name) ? name.replace(/-\d$/, '') : null
  /** Sessions that were started by hand. */
  const started: Agent[] = []
  const created: Agent[] = []
  const clones: string[] = []
  const stopped = new Set<string>()
  let providers = PROVIDERS
  const agentOf = (id: string) => [...AGENTS, ...started].find(([name]) => sessionId(name) === id) ?? fail(`session not found: "${id}"`)
  const stateOf = ([name, , agentState]: Agent): AgentState => {
    if (paused.agents.has(name)) return 'suspended'
    return !live || agentState === 'suspended' || asleep.has(name) || ended.has(name) ? 'stopped' : agentState
  }
  const session = ([name, rig, agentState, provider, , , minutes]: Agent): SessionRow | null => {
    if (!live || agentState === 'stopped' || agentState === 'suspended' || ended.has(name)) return null
    const id = sessionId(name)
    const held = [...project.tasks.values()].find(task => task.assignee === name && task.status === 'in_progress')
    return {
      id, session_name: id, title: name, alias: null, agent: name.replace(/-\d$/, ''), rig, provider, state: asleep.has(name) ? 'suspended' : 'active',
      live: !asleep.has(name), attached: false, last_active: minutesAgo(minutes), active_bead: held ? bead(held.id) : null,
      waiting_for: null, bead: { id, title: null, status: null, issue_type: null, rig: null, project_path: null },
    }
  }
  const agents = (): AgentRow[] => [
    ...[...AGENTS, ...created].map((agent): AgentRow => {
      const [name, rig, , provider, description, size] = agent
      return {
        name, rig, provider, description, housekeeping: false, session: session(agent),
        state: stateOf(agent), pool: poolOf(name),
        scale: size === null ? null : `scaled (min=0, max=${size})`,
      }
    }),
    ...HELPERS.map((name): AgentRow => ({
      name, rig: name.includes('/') ? name.split('/')[0] : null, pool: null, scale: null, provider: null, description: null,
      state: live ? 'idle' : 'stopped', housekeeping: true, session: null,
    })),
  ]
  const working = (): WorkingItem[] => [...project.tasks.values()]
    .filter(task => task.status === 'in_progress' && AGENTS.some(([name]) => name === task.assignee))
    .map(task => ({ bead: bead(task.id), assignee: task.assignee!, agent_name: task.assignee, live: true, updated_at: task.updated_at }))

  const mail = MAIL.map(({ minutes, ...message }, i): MailRow => ({
    ...message, created_at: minutesAgo(minutes), for_you: message.to === 'human', rig: null,
    bead: { id: `pc-mail-${i + 1}`, title: message.subject, status: null, issue_type: null, rig: null, project_path: null },
  }))
  const unread = () => mail.filter(message => message.for_you && !message.read)
  const addMail = (to: string, subject: string, body: string) => mail.unshift({
    from: 'human', to, subject, body, read: false, for_you: false, rig: null, created_at: new Date().toISOString(),
    bead: { id: `pc-mail-${mail.length + 1}`, title: subject, status: null, issue_type: null, rig: null, project_path: null },
  })
  const orders = (results: boolean): OrderRow[] => [
    ...ORDERS.map(({ hours, outcome, ...order }): OrderRow => ({
      ...order, enabled: ordersOn.has(order.name), kind: order.formula ? 'formula' : 'exec', from_pack: false, reason: null,
      due: results ? false : null, last_run: results ? hoursAgo(hours) : null, last_outcome: results ? outcome : null,
    })),
    ...PACK_ORDERS.map((name): OrderRow => ({
      name, description: null, rig: null, kind: 'exec', formula: null, trigger: 'cooldown', when: '5m', enabled: ordersOn.has(name), from_pack: true,
      reason: null, due: results ? false : null, last_run: results ? minutesAgo(3) : null, last_outcome: results ? 'success' : null,
    })),
  ]
  const apply = (change: CityChange) => {
    switch (change.kind) {
      case 'pause_city': paused.city = true; break
      case 'resume_city': paused.city = false; break
      case 'pause_rig': paused.rigs.add(change.name); break
      case 'resume_rig': paused.rigs.delete(change.name); break
      case 'pause_agent': case 'resume_agent':
        for (const [name] of [...AGENTS, ...created]) {
          if (name !== change.name && poolOf(name) !== change.name) continue
          if (change.kind === 'pause_agent') paused.agents.add(name)
          else paused.agents.delete(name)
        }
        break
      case 'sleep_session': asleep.add(agentOf(change.id)[0]); break
      case 'wake_session': asleep.delete(agentOf(change.id)[0]); break
      case 'close_session': ended.add(agentOf(change.id)[0]); break
      case 'restart_session': break
      case 'stop_turn': stopped.add(agentOf(change.id)[0]); break
      case 'enable_order': ordersOn.add(change.name); break
      case 'disable_order': ordersOn.delete(change.name); break
      case 'cancel_run': runStatus = 'canceled'; break
    }
  }
  const convoy = ({ id, title, members, hours }: (typeof CONVOYS)[number]): ConvoyRow => ({
    bead: { id, title, status: 'open', issue_type: 'convoy', rig: 'harbor', project_path: PROJECT_PATH },
    closed: members.filter(member => bead(member).status === 'closed').length,
    total: members.length, created_at: hoursAgo(hours), updated_at: hoursAgo(hours / 5),
  })
  /** Codex in its sandbox: it is started, finds no work and stops, again and again. */
  const notPickedUp = (): AttentionItem[] => {
    const task = project.tasks.get('harbor-h1w')
    if (task?.status !== 'open' || task.assignee) return []
    return [{
      kind: 'worker', title: `${task.id} is not picked up`, at: minutesAgo(26), target: 'pc-harbor-tester', bead: bead(task.id),
      detail: 'It was given to harbor/tester, which stopped 6 times in 15 minutes without claiming it.',
      worker: {
        problem: 'replaced', agent: 'harbor/tester', stops: 6, waiting: 0, provider: 'Codex', is_codex: true, model: 'gpt-5.5',
        sandboxed: true, evidence: ['task_unreadable'],
      },
    }]
  }
  const stuck = (): AttentionItem[] => [...notPickedUp(), ...working().filter(item => item.assignee === 'harbor/coder-2').map((item): AttentionItem => ({
    kind: 'claim', worker: null, title: `${item.assignee} is not getting started`, at: minutesAgo(34), target: null, bead: item.bead,
    detail: 'It claimed this bead, then did nothing. Gas City restarts it.',
  }))]
  const runs = (): RunRow[] => live
    ? [{ bead: bead('harbor-t1a'), formula: 'fix-and-review', status: runStatus, target: 'harbor/coder-1', started_at: minutesAgo(41), updated_at: minutesAgo(2), error: null }]
    : []
  const spent = (share: number) => ({
    model_calls: Math.round(412 * share), input_tokens: 2_140_000 * share, output_tokens: 186_000 * share,
    cache_tokens: 9_800_000 * share, cost_usd: 14.2 * share, unpriced: 0, compute_seconds: 21_600 * share,
  })

  const handlers: GasCityHandlers = {
    ...createPackHandlers(packs, path => info(path, 'files')),
    ...createCityWork({ info: path => info(path, 'files'), bead, isLive: () => live, runs, spent }),
    ...publishHandlers,
    getGasCityContext: path => {
      const rig = exists ? RIGS.find(({ path: folder }) => folder === path) : undefined
      const role = exists && path === CITY_PATH ? 'city' : rig ? 'rig' : 'none'
      return {
        project_path: path, remote: path === REMOTE_PROJECT.project_path, role, problems: [],
        matches: role === 'none' ? [] : [{ city_name: CITY_NAME, city_path: CITY_PATH, rig_name: rig?.name ?? null, registered: true }],
      }
    },
    listGasCities: path => ({
      gc: option === 'not-installed'
        ? { found: false, path: null, version: null, note: null }
        : { found: true, path: '/usr/local/bin/gc', version: '1.5.3', note: null },
      supervisor: { running: exists && option !== 'off', version: '1.5.3', dashboard_url: exists && option !== 'off' ? 'http://127.0.0.1:8372/' : null },
      cities: exists && path !== REMOTE_PROJECT.project_path ? [city] : [],
      truncated: false, problems: [],
    } satisfies GasCityList),
    getCityOverview: (path, loadDetails) => {
      const section = info(path, loadDetails)
      const known = !section.needs_details
      const tasks = [...project.tasks.values()]
      const rows = agents()
      const problems = live ? stuck() : []
      const busy = live ? working() : []
      const forYou = known ? groupRepeated(unread(), message => ({ between: [message.from], subject: message.subject, at: message.created_at, id: message.bead.id })) : []
      return {
        info: section, version: live ? '1.5.3' : null, uptime_seconds: live ? 372 * 60 : null, suspended: paused.city,
        agents: live ? { running: rows.filter(row => row.state === 'working' || row.state === 'idle').length, total: rows.length, suspended: paused.agents.size, quarantined: 0 } : null,
        work: known
          ? {
              in_progress: tasks.filter(task => task.status === 'in_progress').length,
              ready: tasks.filter(task => task.status === 'open' && project.openBlockers(task).length === 0).length,
              open: tasks.filter(task => task.status === 'open').length,
            }
          : null,
        unread_mail: known ? unread().length : null, rig_count: RIGS.length,
        working: busy, working_total: busy.length,
        needs_you: forYou.map(({ newest: message, earlier }) => ({
          kind: 'mail', worker: null, title: message.subject, detail: `Mail from ${message.from}${earlier.length > 0 ? `, ${timesText(earlier.length + 1)}` : ''}`, bead: message.bead, at: message.created_at, target: message.bead.id,
        })),
        needs_you_total: forYou.length, stuck: problems, stuck_total: problems.length,
      }
    },
    listCityAgents: (path, loadDetails) => ({ info: info(path, loadDetails), agents: agents(), other_sessions: started.flatMap(agent => session(agent) ?? []), ...all(agents()) }),
    listCityRigs: (path, loadDetails) => {
      const section = info(path, loadDetails)
      const rigs: RigRow[] = [
        { name: CITY_NAME, path: CITY_PATH, prefix: 'pc', default_branch: null, hq: true, suspended: null, exists: true, has_beads: true, agents_running: null, agents_total: null, also_in: [] },
        ...[...PROJECTS, ...clones.map(name => ({ name, project_path: `${CITY_PATH}/rigs/${name}`, prefix: name.slice(0, 2) }))].map(({ name, project_path, prefix }): RigRow => {
          const own = agents().filter(agent => agent.rig === name)
          return {
            name, path: project_path, prefix, default_branch: 'main', hq: false, suspended: section.needs_details ? null : paused.rigs.has(name), exists: true, has_beads: true,
            agents_running: live ? own.filter(agent => agent.state === 'working' || agent.state === 'idle').length : null,
            agents_total: section.needs_details ? null : own.length, also_in: [],
          }
        }),
      ]
      return { info: section, rigs, ...all(rigs) }
    },
    listCityConvoys: (path, loadDetails) => {
      const section = info(path, loadDetails)
      const rows = section.needs_details ? [] : convoys.map(convoy)
      return { info: section, convoys: rows, ...all(rows) }
    },
    getCityConvoy: (path, id, loadDetails) => {
      const found = convoys.find(item => item.id === id) ?? fail(`No convoy ${id}`)
      // An agent takes the first issue of a new convoy between the first and the second look.
      const first = found.members.find(member => sentTo.has(member) && dispatchIssue(member).state === 'ready')
      if (found.looks++ === 1 && first) Object.assign(project.get(first), { status: 'in_progress', assignee: 'harbor/coder-3' })
      const { bead: link, closed, total } = convoy(found)
      const members = found.members.map(member => ({ bead: bead(member), assignee: project.tasks.get(member)?.assignee ?? null }))
      return { info: info(path, loadDetails), bead: link, closed, total, owner: null, target: null, merge: null, notify: null, owned: false, members, truncated: false }
    },
    listCityOrders: (path, results) => ({ info: info(path, 'files'), orders: orders(results && live), ...all(orders(false)) }),
    listCityMail: (path, loadDetails) => {
      const section = info(path, loadDetails)
      const messages = section.needs_details ? [] : mail.filter(message => live || message.for_you).map(message => ({ ...message }))
      return { info: section, messages, only_yours: !live && !section.needs_details, ...all(messages) }
    },
    listCityActivity: (path, routine, allCities) => {
      const shown = EVENTS.filter(event => routine || !event.routine)
      return {
        info: info(path, 'files'), hidden: EVENTS.length - shown.length, truncated: false,
        events: [...allCities ? [OTHER_CITY] : [], ...shown.map(({ minutes, bead: id, failure = false, kind, actor, subject, detail }, i): CityEventRow => ({
          key: String(900 - i), city: allCities ? CITY_NAME : null, at: minutesAgo(minutes), kind, actor, subject, failure, bead: id ? bead(id) : null,
          detail: detail ?? (id ? bead(id).title : null),
        }))],
      }
    },
    getCityUsage: path => ({ info: info(path, 'files'), available: live, today: live ? spent(0.6) : null, last_24h: live ? spent(1) : null }),
    ...createExternalChatHandlers(),
    listRemoteCities: () => [{
      key: 'staging', name: 'staging', city: 'harbor-staging', default: false, origin: 'https://city.harbor.example', blocked: null, insecure: false, read_only: false, helper: null,
    }],
    readRemoteCity: () => ({ paused: false, agents: 4, running: 1, rigs: 2, partial: false }),
    pauseRemoteCity: () => fail('Nothing runs in the sample project. Open your own project to use this.'),
    watchCityStream: () => null,
    sendCityFormula: (project, path, target, id) => handlers.sendIssueToCity(project, path, target, id),
    readCityReport: (path, report) => {
      const sample = {
        github: { title: 'Update berth availability', monitor: 'harbor', number: '42', state: 'open', actionable: 'Yes', failure_kind: 'failed checks' },
        health: { city: 'port-city', status: 'ok' },
        readiness: { name: 'claude', display_name: 'Claude Code', status: 'configured' },
        services: { service_name: 'dashboard', state: 'running', address: 'http://127.0.0.1:8372/v0/city/port-city/svc/dashboard' },
        maintenance: { enabled: 'Yes', in_flight: 'No' },
        history: { created_at: minutesAgo(12), exit_code: '0' },
        thread: { subject: 'Review the fix', from: 'harbor/coder-1' },
        skills: { name: 'review', source: 'city' },
        mcp: { name: 'beads', transport: 'stdio' },
        reliability: { sessions: '12', crashed: '0' },
      }
      return { info: info(path, 'files'), rows: [{ cells: Object.entries(sample[report]) }], truncated: false }
    },
    inspectGasCityMachine: () => ({
      running: exists && state !== 'supervisor_off', version: '1.5.3', address: 'http://127.0.0.1:8372', installed: exists,
      accounts: exists ? [{ service: 'https://gascity.com', signed_in_at: minutesAgo(60 * 24 * 12), is_default: true }] : [],
      metrics: { state: 'disabled', reason: null, receiver: null }, problems: [],
    }),
    checkCity: (path, names) => {
      const checks = DOCTOR_CHECKS.filter(({ name }) => names.length === 0 || names.includes(name))
      return { info: info(path, 'files'), passed: checks.filter(({ status }) => status === 'ok').length, checks }
    },
    readCityTrace: (path, filter) => {
      const fits = TRACE.filter(({ agent }) => !filter.agent || agent === filter.agent)
      const count = (key: 'kind' | 'reason') => [...new Set(fits.map(record => record[key]))].filter(name => name !== null)
        .map(name => ({ name, count: fits.filter(record => record[key] === name).length }))
      const records = fits.filter(({ kind, reason }) => (!filter.kind || kind === filter.kind) && (!filter.reason || reason === filter.reason))
      return {
        info: info(path, 'files'), records, total: records.length, kinds: count('kind'), reasons: count('reason'),
        traced: [{ agent: 'harbor/coder', is_automatic: false, level: 'detail', ends_at: new Date(Date.now() + 9 * 60_000).toISOString() }],
      }
    },
    startCityLoop: () => fail('Starting a loop requires a running local city.'),
    accessRemoteCity: () => fail('No context of the sample has a helper.'),
    configureCityProvider: () => fail('Provider changes require a local city.'),
    runCityOperation: () => fail('These controls require a running local city. The sample is read-only here.'),
    listCityRuns: path => ({ info: info(path, 'files'), available: live, runs: runs(), ...all(runs()) }),
    planCityDispatch: (_path, change, ids) => {
      const wanted = [...ids, ...(change ? project.labelled(`openspec:${change}`).map(({ id }) => id) : [])]
      const found = new Set<string>()
      const add = (id: string) => {
        if (found.has(id)) return
        found.add(id)
        for (const task of project.tasks.values()) if (task.parent === id) add(task.id)
      }
      wanted.forEach(add)
      const order = ['ready', 'waits', 'left_out']
      return {
        more: 0,
        issues: [...found].map(dispatchIssue)
          .sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.priority - b.priority || (a.id < b.id ? -1 : 1)),
      }
    },
    getDispatchTargets: (projectPath, path) => {
      const rig = RIGS.find(({ path: folder }) => folder === projectPath)?.name ?? fail(`This project is not part of the city ${CITY_NAME}`)
      const pools = new Map<string, AgentRow[]>()
      for (const agent of live ? agents() : []) {
        if (agent.rig !== rig || agent.housekeeping) continue
        const name = agent.pool ?? agent.name
        pools.set(name, [...(pools.get(name) ?? []), agent])
      }
      return {
        info: info(path, 'files'), rig, city_suspended: paused.city, rig_suspended: paused.rigs.has(rig),
        targets: [...pools].map(([name, members]): DispatchTarget => ({
          name, max: members.length, provider: members[0].provider, ...SETTINGS[members[0].provider ?? ''],
          running: members.filter(({ session: running }) => running).length,
          busy: members.filter(({ session: running }) => running?.active_bead).length,
          suspended: members.every(({ state: agentState }) => agentState === 'suspended'),
        })),
      }
    },
    createCityConvoy: (_project, _city, title, members) => {
      const id = `harbor-cv${convoys.length + 1}`
      convoys.unshift({ id, title, members, hours: 0, looks: 0 })
      return id
    },
    sendIssueToCity: (_project, _city, target, id) => {
      const { reason } = dispatchIssue(id)
      if (reason) return { outcome: 'left_out', reason, message: null }
      sentTo.set(id, target)
      return { outcome: 'sent', reason: null, message: null }
    },
    lookAtSession: (_city, id, pages) => {
      const agent = agentOf(id)
      const [name, , agentState, provider] = agent
      const row = session(agent)
      const isLive = row?.live ?? false
      const settings = SETTINGS[provider]
      return {
        session: row ?? { ...session([name, agent[1], 'idle', provider, null, null, 0])!, state: 'closed', live: false },
        model: provider === 'Codex' ? 'gpt-5.5' : 'opus', effort: settings.effort, permission_mode: settings.permission_mode,
        is_busy: isLive ? agentState === 'working' && name !== 'harbor/coder-2' && !stopped.has(name) : null,
        screen: isLive ? sessions.screen(name) : null, ...sessions.look(name, pages), problems: [],
      }
    },
    listCityProviders: path => ({ info: info(path, 'files'), providers }),
    checkCityProviders: () => CHECKS,
    openProviderSignIn: () => null,
    setProviderDefaults: (_city, name, values) => {
      providers = providers.map(provider => provider.name !== name ? provider
        : { ...provider, in_city: true, options: provider.options.map(option => ({ ...option, value: values[option.key] ?? option.value })) })
      return null
    },
    createCityAgent: (_city, { name, provider, paused: isPaused }) => {
      if (agents().some(agent => agent.name === name)) fail(`agent "${name}" already exists`)
      created.push([name, null, 'stopped', providers.find(other => other.name === (provider || 'claude'))!.display_name, null, null, 0])
      if (isPaused) paused.agents.add(name)
      return null
    },
    listCityReminders: () => ({ reminders: exists ? REMINDERS : [], truncated: false }),
    listSessionHelpers: (_city, id) => agentOf(id)[0] === 'harbor/coder-1' ? ['agent-berth-search'] : [],
    readSessionHelper: () => [
      { role: 'user', text: 'Find every place that builds the subject line of an email.', at: minutesAgo(39) },
      { role: 'assistant', text: 'There are two: src/mail/reservation.ts and src/mail/reminder.ts. Only the first one is about reservations.', at: minutesAgo(38) },
    ],
    cloneCityRig: (_city, { name }) => { clones.push(name); return true },
    startCitySession: (_city, { source, name, alias, title, message }) => {
      const provider = source === 'provider' ? providers.find(other => other.name === name)?.display_name : AGENTS.find(([agent]) => agent === name || poolOf(agent) === name)?.[3]
      const agent: Agent = [title || alias || `${name} (${started.length + 1})`, null, 'idle', provider ?? fail(`Unknown ${source}: ${name}`), null, null, 0]
      started.push(agent)
      if (message) sessions.write(agent[0], message)
      return session(agent)
    },
    changeCity: (_city, change) => { apply(change); return null },
    writeToSession: (_city, id, message) => {
      const [name] = agentOf(id)
      if (ended.has(name)) return 'closed'
      asleep.delete(name)
      sessions.write(name, message)
      return 'sent'
    },
    sendCityMail: (_city, to, subject, body) => { addMail(to, subject, body); return null },
    replyToCityMail: (_city, id, _rig, subject, body) => {
      const message = mail.find(({ bead: link }) => link.id === id) ?? fail(`message not found: "${id}"`)
      message.read = true
      addMail(message.from, `Re: ${subject}`, body)
      return true
    },
    markCityMail: (_city, id, _rig, read) => {
      const message = mail.find(({ bead: link }) => link.id === id) ?? fail(`message not found: "${id}"`)
      message.read = read
      return null
    },
    runCityOrder: async (_city, name) => {
      await new Promise(resolve => setTimeout(resolve, 600))
      const order = ORDERS.find(other => other.name === name)
      if (name === 'refresh-tide-tables') fail('gc order run: exec failed: exit status 1\nThe tide service answered 503')
      if (!order?.formula) return { output: 'Looked at 4 databases.\nNothing to repair.', run: null, agent: null }
      return { output: null, run: { id: 'harbor-wf9', title: null, status: null, issue_type: null, rig: 'harbor', project_path: null }, agent: `${order.rig}/coder` }
    },
    lookAtRun: async (path, id) => {
      const { runs } = await handlers.listCityRuns(path)
      const run = runs.find(({ bead: link }) => link.id === id) ?? fail(`run not found: ${id}`)
      const isOff = runStatus === 'canceled'
      return {
        run,
        steps: RUN_STEPS.map(({ title, status, agent }, i) => ({
          bead: { id: `${id}-s${i + 1}`, title, status: null, issue_type: null, rig: 'harbor', project_path: null },
          status: isOff && status !== 'completed' ? 'canceled' : status, assignee: agent && sessionId(agent),
        })),
      }
    },
    powerCity: async (_city, on) => {
      await new Promise(resolve => setTimeout(resolve, POWER_MS))
      state = on ? 'running' : 'stopped'
      live = on
      city.state = state
      return null
    },
  }
  return handlers
}
