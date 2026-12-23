import { emit } from '@tauri-apps/api/event'
import type {
  GitnexusAnalyzeProgress, GitnexusError, GitnexusRisk, GitnexusState, GitnexusStatus, ImpactDirection, ProcessDetail, ProcessSummary,
  SymbolDetail, SymbolRef,
} from '../bindings'
import { hoursAgo } from './data'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'

// [name, file, line, cluster]
type SymbolRow = [name: string, file: string, line: number, cluster: string]
const SYMBOLS: SymbolRow[] = [
  ['createReservation', 'src/api/reservations.ts', 41, 'Reservations'],
  ['cancelReservation', 'src/api/reservations.ts', 96, 'Reservations'],
  ['importReservations', 'src/jobs/importReservations.ts', 12, 'Reservations'],
  ['submitReservation', 'src/web/reservationForm.ts', 58, 'Web'],
  ['reserveBerth', 'src/reservations/reserve.ts', 19, 'Reservations'],
  ['releaseBerth', 'src/reservations/release.ts', 9, 'Reservations'],
  ['withTransaction', 'src/db/transaction.ts', 8, 'Database'],
  ['insertReservation', 'src/db/reservations.ts', 22, 'Database'],
  ['mapConstraintError', 'src/api/errors.ts', 17, 'Reservations'],
  ['findOverlap', 'src/db/reservations.ts', 64, 'Database'],
  ['formatRange', 'src/lib/range.ts', 5, 'Reservations'],
  ['publishEvent', 'src/events/bus.ts', 30, 'Notifications'],
  ['notifySkipper', 'src/notifications/skipper.ts', 14, 'Notifications'],
  ['sendEmail', 'src/notifications/email.ts', 27, 'Notifications'],
  ['importTides', 'src/importer/tides.ts', 11, 'Importer'],
  ['readTideFile', 'src/importer/tides.ts', 48, 'Importer'],
  ['parseRow', 'src/importer/tides.ts', 73, 'Importer'],
  ['parseRow', 'src/importer/vessels.ts', 35, 'Importer'],
  ['importVessels', 'src/importer/vessels.ts', 10, 'Importer'],
  ['toUtc', 'src/lib/time.ts', 3, 'Importer'],
  ['login', 'src/auth/login.ts', 21, 'Auth'],
  ['createSession', 'src/auth/session.ts', 16, 'Auth'],
  ['refreshSession', 'src/auth/session.ts', 52, 'Auth'],
  ['signToken', 'src/auth/token.ts', 9, 'Auth'],
  ['loadKey', 'src/security/keys.ts', 24, 'Security'],
  ['verifyWebhook', 'src/security/webhook.ts', 13, 'Security'],
  ['openArrivalsFeed', 'src/realtime/arrivals.ts', 18, 'Realtime'],
  ['scheduleRetry', 'src/realtime/retry.ts', 7, 'Realtime'],
  ['reconnect', 'src/realtime/retry.ts', 29, 'Realtime'],
]
const idOf = ([name, file]: SymbolRow) => `Function:${file}:${name}`
const refOf = (row: SymbolRow): SymbolRef => ({ id: idOf(row), name: row[0], kind: 'Function', file: row[1] })
const byId = new Map(SYMBOLS.map(row => [idOf(row), row]))
/** `name`, or `name@part-of-the-path` when two symbols share it. */
const find = (key: string) => {
  const [name, path = ''] = key.split('@')
  return SYMBOLS.find(row => row[0] === name && row[1].includes(path))!
}

/** Each flow is a chain of calls, as in a real index. */
const FLOWS = [
  'createReservation reserveBerth withTransaction insertReservation mapConstraintError findOverlap formatRange',
  'cancelReservation releaseBerth publishEvent notifySkipper sendEmail',
  'importTides readTideFile parseRow@tides toUtc',
  'importVessels parseRow@vessels toUtc',
  'login refreshSession createSession signToken loadKey',
  'openArrivalsFeed scheduleRetry reconnect',
  'createReservation publishEvent notifySkipper sendEmail',
].map((chain, index) => {
  const steps = chain.split(' ').map(find)
  const pascal = ([name]: SymbolRow) => name[0].toUpperCase() + name.slice(1)
  return { id: `proc_${index}_${steps[0][0].toLowerCase()}`, name: `${pascal(steps[0])} → ${pascal(steps[steps.length - 1])}`, steps }
})
const crossesClusters = (steps: SymbolRow[]) => steps.some(step => step[3] !== steps[0][3])

const CALLS = new Set(FLOWS.flatMap(({ steps }) => steps.slice(1).map((step, i) => `${idOf(steps[i])} ${idOf(step)}`)))
for (const pair of [
  'importReservations createReservation', 'submitReservation createReservation', 'verifyWebhook loadKey',
]) {
  CALLS.add(pair.split(' ').map(key => idOf(find(key))).join(' '))
}
const EDGES = [...CALLS].map(edge => edge.split(' '))
const callersOf = (id: string) => EDGES.filter(([, to]) => to === id).map(([from]) => from)
const calleesOf = (id: string) => EDGES.filter(([from]) => from === id).map(([, to]) => to)
const refs = (ids: string[]) => ids.map(id => refOf(byId.get(id)!))

function impactOf(id: string, next: (id: string) => string[]): ImpactDirection {
  const seen = new Set([id])
  const depths: ImpactDirection['depths'] = []
  let level = [id]
  for (let depth = 1; depth <= 3; depth++) {
    level = [...new Set(level.flatMap(next))].filter(other => !seen.has(other))
    if (level.length === 0) break
    level.forEach(other => seen.add(other))
    depths.push({ depth, total: level.length, symbols: refs(level) })
  }
  const total = seen.size - 1
  const flows = FLOWS.filter(flow => flow.steps.some(step => seen.has(idOf(step))))
  const entries = new Map<string, number>()
  for (const { steps } of flows) entries.set(idOf(steps[0]), (entries.get(idOf(steps[0])) ?? 0) + 1)
  const areas = new Map<string, number>()
  for (const other of seen) if (other !== id) areas.set(byId.get(other)![3], (areas.get(byId.get(other)![3]) ?? 0) + 1)
  const risk: GitnexusRisk = total === 0 ? 'unknown' : total > 5 ? 'high' : total > 2 ? 'medium' : 'low'
  return {
    total,
    risk,
    risk_note: total === 0
      ? 'No callers resolved. Absence of edges is not evidence the symbol is unused. Confirm with a text search before treating the change as safe.'
      : null,
    partial: false,
    depths,
    flows: total === 0 ? [] : [...entries].map(([entry, flow_count]) => {
      const { name, file } = refOf(byId.get(entry)!)
      return { entry: name, file, flow_count }
    }),
    areas: [...areas].map(([name, symbol_count]) => ({ name, symbol_count, direct: true })),
  }
}

type GitnexusHandlers = Pick<CommandHandlers,
  | 'getGitnexusStatus' | 'runGitnexusAnalyze' | 'listGitnexusProcesses' | 'getGitnexusProcess'
  | 'findIssuesTouchingProcess' | 'getGitnexusSymbol' | 'runGitnexusImpact' | 'lookupSymbols'>

/** The GitNexus commands, answered from the invented call graph above. */
export function createGitnexusHandlers(option: DemoOptions['gitnexus'], analyzeMs = 3000): GitnexusHandlers {
  const STATES: Record<typeof option, GitnexusState> = {
    fresh: 'fresh', stale: 'stale', off: 'not_installed', unindexed: 'not_indexed', broken: 'unreadable',
    outdated: 'not_indexed', 'too-large': 'not_indexed',
  }
  let state = STATES[option]
  let indexedAt = hoursAgo(state === 'stale' ? 72 : 0.2)
  let startedAt: number | null = null
  let error: GitnexusError | null = null

  const status = (project: string): GitnexusStatus => {
    const shown = project.startsWith('ssh://') && state !== 'not_installed' ? 'remote' : state
    const readable = shown === 'fresh' || shown === 'stale'
    return {
      state: shown,
      repo_root: shown === 'remote' || shown === 'not_installed' ? null : project,
      worktree: false,
      indexed_at: readable || shown === 'unreadable' ? indexedAt : null,
      commits_behind: readable ? (shown === 'stale' ? 12 : 0) : null,
      symbols: readable ? 1204 : null,
      flows: readable ? FLOWS.length : null,
      files: shown === 'not_indexed' ? (option === 'too-large' ? 48_210 : 164) : null,
      analyzing: startedAt !== null,
      analyzing_seconds: startedAt === null ? null : Math.floor((Date.now() - startedAt) / 1000),
      analyze_error: error,
    }
  }
  const needsIndex = (project: string) => {
    const { state: shown } = status(project)
    if (shown !== 'fresh' && shown !== 'stale') fail({ kind: shown, message: `GitNexus is ${shown.replace('_', ' ')}.` })
  }
  const missing = (message: string) => fail({ kind: 'not_found', message })

  return {
    getGitnexusStatus: status,
    runGitnexusAnalyze: project => {
      const progress = (stage: GitnexusAnalyzeProgress['stage']): GitnexusAnalyzeProgress =>
        ({ project_path: project, stage, error })
      if (state === 'not_installed') fail({ kind: 'not_installed', message: 'GitNexus is not installed.' })
      if (startedAt !== null) fail({ kind: 'busy', message: 'This project is already being indexed.' })
      startedAt = Date.now()
      error = null
      setTimeout(() => {
        startedAt = null
        if (option === 'too-large') {
          error = { kind: 'out_of_memory', message: 'GitNexus ran out of memory.' }
          void emit('gitnexus_analyze_progress', progress('failed'))
          return
        }
        state = 'fresh'
        indexedAt = new Date().toISOString()
        void emit('gitnexus_analyze_progress', progress('finished'))
      }, analyzeMs)
      return progress('started')
    },
    listGitnexusProcesses: project => {
      needsIndex(project)
      return FLOWS.map(({ id, name, steps }): ProcessSummary => ({
        id, name, cluster: steps[0][3], crosses_clusters: crossesClusters(steps), step_count: steps.length, entry_file: steps[0][1],
      }))
    },
    getGitnexusProcess: (project, processId) => {
      needsIndex(project)
      const { id, name, steps } = FLOWS.find(flow => flow.id === processId) ?? missing('This flow is no longer in the index.')
      return {
        id, name, cluster: steps[0][3], crosses_clusters: crossesClusters(steps),
        steps: steps.map((row, i) => ({
          step: i + 1, symbol_id: idOf(row), symbol: row[0], kind: 'Function', file: row[1],
          start_line: row[2], end_line: row[2] + 18, cluster: row[3],
        })),
      } satisfies ProcessDetail
    },
    findIssuesTouchingProcess: (project, processId) => {
      needsIndex(project)
      return processId === FLOWS[0].id
        ? [{ id: 'harbor-9k2.2', title: 'Reject overlapping reservations at write time', overlap_count: 3 }]
        : []
    },
    getGitnexusSymbol: (project, symbolId) => {
      needsIndex(project)
      const row = byId.get(symbolId) ?? missing(`Symbol '${symbolId}' not found`)
      return {
        symbol: refOf(row), start_line: row[2], end_line: row[2] + 18,
        callers: refs(callersOf(symbolId)), callers_incomplete: false,
        callees: refs(calleesOf(symbolId)), callees_incomplete: false,
        flows: FLOWS.flatMap(({ id, name, steps }) => {
          const step = steps.indexOf(row) + 1
          return step === 0 ? [] : [{ id, name, step, step_count: steps.length }]
        }),
      } satisfies SymbolDetail
    },
    runGitnexusImpact: (project, name, symbolId) => {
      needsIndex(project)
      const matches = symbolId ? [byId.get(symbolId)].filter(row => row !== undefined) : SYMBOLS.filter(row => row[0] === name)
      if (matches.length === 0) missing(`Target '${name}' not found`)
      if (matches.length > 1) {
        return {
          status: 'ambiguous',
          total: matches.length,
          candidates: matches.map(row => ({ symbol: refOf(row), line: row[2], impacted: impactOf(idOf(row), callersOf).total })),
        }
      }
      const id = idOf(matches[0])
      const downstream = { ...impactOf(id, calleesOf), risk_note: null }
      return { status: 'found', symbol: refOf(matches[0]), upstream: impactOf(id, callersOf), downstream }
    },
    lookupSymbols: (project, names) => {
      needsIndex(project)
      return names.map(name => {
        const matches = SYMBOLS.filter(row => row[0] === name)
        return matches.length === 0 ? null : {
          symbol: refOf(matches[0]), callers: callersOf(idOf(matches[0])).length, same_name_count: matches.length,
        }
      })
    },
  }
}
