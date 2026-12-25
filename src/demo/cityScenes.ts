import type { AgentRow, AgentState, AttentionItem, BeadLink, CityEventRow, CitySummary, RunRow } from '../bindings'
import { PROJECTS, hoursAgo } from './data'
import type { createGasCityHandlers } from './gascity'
import type { DemoOptions } from './options'

/** Other moments in the life of the invented city. What a scene does not say is as in the running city. */
type Bead = [id: string, title: string]
interface Scene {
  rigs: string[]
  agents: Array<[name: string, state: AgentState, minutes: number, bead?: Bead]>
  needsYou: AttentionItem[]
  stuck: AttentionItem[]
  /** Finished beads, with the minutes since then. */
  finished: Array<[minutes: number, id: string, title: string]>
  runs: Array<[bead: Bead, formula: string, target: string, minutes: number]>
  ready: number
  uptimeHours: number
  failedOrder: boolean
}

const PREFIX: Record<string, string> = { harbor: 'harbor', tidepool: 'tide', 'signal-box': 'sig', 'pilot-app': 'pilot' }
const rigOf = (id: string) => Object.keys(PREFIX).find(rig => id.startsWith(`${PREFIX[rig]}-`)) ?? null
const folder = (rig: string) => PROJECTS.find(({ name }) => name === rig)?.project_path ?? `/home/dev/code/${rig}`
const minutesAgo = (minutes: number) => hoursAgo(minutes / 60)

const link = ([id, title]: Bead, status: string): BeadLink => {
  const rig = rigOf(id)
  return { id, title, status, issue_type: 'task', rig, project_path: rig && folder(rig) }
}
const item = (kind: AttentionItem['kind'], title: string, detail: string, minutes: number, target: string | null = null, bead?: Bead): AttentionItem => ({
  kind, title, detail, at: minutesAgo(minutes), target, bead: bead ? link(bead, 'in_progress') : null, worker: null,
})

const OVERLAP: Bead = ['harbor-9k2.2', 'Reject overlapping reservations at write time']
const EMAIL: Bead = ['harbor-t1a', 'Show the berth number in the reservation email']
const TIDES: Bead = ['tide-7c1', 'Read the new format of the tide tables']

const SCENES: Record<'busy' | 'stuck' | 'small', Scene> = {
  busy: {
    rigs: ['harbor', 'tidepool', 'signal-box', 'pilot-app'],
    agents: [
      ['harbor/coder-1', 'working', 1, EMAIL],
      ['harbor/coder-2', 'working', 2, OVERLAP],
      ['harbor/coder-3', 'working', 1, ['harbor-h1w', 'Outdated image decoder has a known vulnerability']],
      ['harbor/coder-4', 'working', 4, ['harbor-p5y', 'Say which berth is taken in the error message']],
      ['harbor/reviewer', 'working', 1, ['harbor-9k2.1', 'Migration for berth reservations']],
      ['harbor/tester', 'idle', 6],
      ['tidepool/coder-1', 'working', 3, TIDES],
      ['tidepool/coder-2', 'working', 1, ['tide-7c4', 'Warn when a table is older than a month']],
      ['tidepool/writer', 'idle', 12],
      ['signal-box/coder-1', 'working', 2, ['sig-31', 'Send one message when a berth becomes free']],
      ['signal-box/coder-2', 'working', 5, ['sig-34', 'Try again when the mail server does not answer']],
      ['signal-box/reviewer', 'idle', 9],
      ['pilot-app/coder-1', 'working', 1, ['pilot-88', 'Remember the last harbour a pilot looked at']],
      ['pilot-app/tester', 'stopped', 0],
      ['mayor', 'idle', 3],
    ],
    needsYou: [], stuck: [],
    finished: [
      [6, 'harbor-t3c', 'Say why a reservation was refused'],
      [19, 'sig-30', 'Keep a list of messages that were sent'],
      [44, 'tide-7c0', 'Store the source of every tide table'],
      [52, 'pilot-86', 'Larger buttons for wet hands'],
      [75, 'harbor-4fd', 'Importer reports how many rows it skipped'],
      [98, 'sig-28', 'Leave out skippers who opted out'],
      [130, 'harbor-t2b', 'Importer stops at the first empty line'],
      [141, 'pilot-85', 'Show the depth next to the berth'],
      [205, 'tide-6f9', 'Test tables from three harbours'],
      [262, 'harbor-9k2.0', 'Decide how long a berth stays reserved'],
      [318, 'sig-27', 'Plain text version of every message'],
      [330, 'sig-26', 'Name the harbour in the subject line'],
      [415, 'tide-6f4', 'Faster lookup of the next high tide'],
      [560, 'harbor-8b7', 'Remove the old berth calendar'],
    ],
    runs: [[EMAIL, 'fix-and-review', 'harbor/coder-1', 41], [TIDES, 'plan-and-build', 'tidepool/coder-1', 95], [['sig-31', 'Send one message when a berth becomes free'], 'fix-and-review', 'signal-box/coder-1', 17]],
    ready: 23, uptimeHours: 52, failedOrder: false,
  },
  stuck: {
    rigs: ['harbor', 'tidepool', 'signal-box'],
    agents: [
      ['harbor/coder-1', 'working', 1, EMAIL],
      ['harbor/coder-2', 'working', 74, OVERLAP],
      ['harbor/reviewer', 'idle', 6],
      ['harbor/tester', 'quarantined', 31],
      ['tidepool/coder-1', 'working', 48, TIDES],
      ['tidepool/writer', 'suspended', 0],
      ['signal-box/coder-1', 'stopped', 0],
      ['signal-box/coder-2', 'stopped', 0],
      ['mayor', 'idle', 3],
    ],
    needsYou: [
      item('question', 'tidepool/coder-1 asks for permission', 'It wants to run a command and waits for your answer.', 12, 'pc-tidepool-coder-1', TIDES),
      item('mail', 'Email or text message for skippers?', 'Mail from mayor', 18, 'pc-mail-1'),
      item('mail', 'BLOCKED: Cannot commit the tide table', 'Mail from tidepool/coder-1, 3 times', 26, 'pc-mail-2'),
    ],
    stuck: [
      item('claim', 'harbor/coder-2 is not getting started', 'It claimed this bead, then did nothing. Gas City restarts it.', 74, null, OVERLAP),
      item('claim', 'tidepool/coder-1 is not getting started', 'It claimed this bead, then did nothing. Gas City restarts it.', 48, null, TIDES),
      item('agent', 'harbor/tester keeps failing', 'It stopped 5 times in 10 minutes, so Gas City no longer restarts it.', 31, 'harbor/tester'),
    ],
    finished: [
      [260, 'harbor-t2b', 'Importer stops at the first empty line'],
      [410, 'tide-6f9', 'Test tables from three harbours'],
    ],
    runs: [[EMAIL, 'fix-and-review', 'harbor/coder-1', 41]],
    ready: 12, uptimeHours: 9, failedOrder: true,
  },
  small: {
    rigs: ['harbor'],
    agents: [
      ['harbor/coder-1', 'working', 1, EMAIL],
      ['harbor/reviewer', 'idle', 6],
    ],
    needsYou: [], stuck: [],
    finished: [
      [35, 'harbor-t3c', 'Say why a reservation was refused'],
      [170, 'harbor-4fd', 'Importer reports how many rows it skipped'],
      [300, 'harbor-t2b', 'Importer stops at the first empty line'],
    ],
    runs: [], ready: 6, uptimeHours: 6, failedOrder: false,
  },
}

type Handlers = ReturnType<typeof createGasCityHandlers>

export function stageCity(option: DemoOptions['gascity'], base: Handlers): Handlers {
  if (option !== 'busy' && option !== 'stuck' && option !== 'small') return base
  const scene = SCENES[option]
  const rigs: CitySummary['rigs'] = scene.rigs.map(name => ({ name, path: folder(name), exists: true, has_beads: true }))
  const all = <T>(items: T[]) => ({ total: items.length, truncated: false })

  const agents = scene.agents.map(([name, state, minutes, held]): AgentRow => {
    const rig = name.includes('/') ? name.split('/')[0] : null
    const provider = /reviewer|tester/.test(name) ? 'Codex' : 'Claude Code'
    const pool = /-\d$/.test(name) ? name.replace(/-\d$/, '') : null
    const id = `pc-${name.replace(/\W/g, '-')}`
    const asks = scene.needsYou.some(({ kind, target }) => kind === 'question' && target === id)
    return {
      name, rig, provider, description: null, housekeeping: false, pool, scale: null, state,
      session: state !== 'working' && state !== 'idle' ? null : {
        id, session_name: id, title: name, alias: null, agent: pool ?? name, rig, provider, state: 'active', live: true, attached: false,
        last_active: minutesAgo(minutes), active_bead: held ? link(held, 'in_progress') : null, waiting_for: asks ? 'tool-approval' : null,
        bead: { id, title: null, status: null, issue_type: null, rig: null, project_path: null },
      },
    }
  })
  const helpers = ['control-dispatcher', ...scene.rigs.map(rig => `${rig}/control-dispatcher`)].map((name): AgentRow => ({
    name, rig: name.includes('/') ? name.split('/')[0] : null, pool: null, scale: null, provider: null, description: null,
    state: 'idle', housekeeping: true, session: null,
  }))
  const rows = [...agents, ...helpers]
  const busy = agents.flatMap(({ name, session }) => session?.active_bead
    ? [{ bead: session.active_bead, assignee: name, agent_name: name, live: true, updated_at: session.last_active }] : [])

  return {
    ...base,
    listGasCities: async path => {
      const list = await base.listGasCities(path)
      return { ...list, cities: list.cities.map(city => ({ ...city, rigs })) }
    },
    getCityOverview: async (path, load) => ({
      ...await base.getCityOverview(path, load),
      uptime_seconds: scene.uptimeHours * 3600 + 720, rig_count: rigs.length,
      agents: {
        running: rows.filter(({ state }) => state === 'working' || state === 'idle').length, total: rows.length,
        suspended: rows.filter(({ state }) => state === 'suspended').length, quarantined: rows.filter(({ state }) => state === 'quarantined').length,
      },
      work: { in_progress: busy.length, ready: scene.ready, open: scene.ready * 2 },
      working: busy, working_total: busy.length,
      needs_you: scene.needsYou, needs_you_total: scene.needsYou.length,
      unread_mail: scene.needsYou.filter(({ kind }) => kind === 'mail').length,
      stuck: scene.stuck, stuck_total: scene.stuck.length,
    }),
    listCityAgents: async (path, load) => ({ ...await base.listCityAgents(path, load), agents: rows, ...all(rows) }),
    listCityActivity: async (path, routine, allCities) => {
      const events: CityEventRow[] = [
        ...scene.finished.map(([minutes, id, title]): CityEventRow => ({
          key: id, city: null, at: minutesAgo(minutes), kind: 'bead.closed', actor: 'cache-reconcile', subject: id, detail: title, failure: false, bead: link([id, title], 'closed'),
        })),
        { key: 'start', city: null, at: hoursAgo(scene.uptimeHours), kind: 'controller.started', actor: 'gc', subject: null, detail: null, failure: false, bead: null },
      ]
      return { ...await base.listCityActivity(path, routine, allCities), events, hidden: 0 }
    },
    listCityOrders: async (path, results) => {
      const list = await base.listCityOrders(path, results)
      return scene.failedOrder ? list : { ...list, orders: list.orders.map(order => ({ ...order, last_outcome: order.last_outcome && 'success' })) }
    },
    listCityRuns: async path => {
      const runs = scene.runs.map(([bead, formula, target, minutes]): RunRow => ({
        bead: link(bead, 'in_progress'), formula, status: 'active', target, started_at: minutesAgo(minutes), updated_at: minutesAgo(1), error: null,
      }))
      return { ...await base.listCityRuns(path), runs, ...all(runs) }
    },
  }
}
