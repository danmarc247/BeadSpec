import type { CassError, CassStatus, SessionHit, SessionMessage } from '../bindings'
// From here and not from the store, which reads what is saved as soon as it loads.
import { SESSION_SEARCH_KEY } from '../lib/sessions/cass'
import { NOW, PROJECT_PATH } from './data'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import { hashOf } from './traceability'

// Invented past sessions of the Harbor project. Nothing here comes from CASS or from a real session.

interface DemoSession {
  file: string
  agent: string
  title: string
  days: number
  /** Another project when missing. */
  workspace?: string
  messages: Array<readonly ['user' | 'assistant' | 'tool', string]>
}

const SESSIONS: DemoSession[] = [
  {
    file: 'claude/harbor/reject-overlaps.jsonl', agent: 'claude_code', title: 'Reject overlapping reservations', days: 0.2, workspace: PROJECT_PATH,
    messages: [
      ['user', 'Work on harbor-9k2.2. Two clerks can still reserve the same berth.'],
      ['assistant', 'The check runs in the browser only. I will let the database refuse an overlap, and answer with a 409.'],
      ['tool', 'test/reservations.test.ts\n  ✗ touching reservations are allowed\n    expected 201, got 409'],
      ['assistant', 'The stricter rule also refuses touching reservations. The range has to exclude its end, because a ferry arrives in the minute in which another boat leaves.'],
      ['user', 'Right, touching reservations have to stay possible.'],
      ['assistant', `All tests pass now. I committed this as ${hashOf('conflict').slice(0, 10)}. harbor-9k2.3 can use the same function for its search.`],
    ],
  },
  {
    file: 'codex/2026/reservation-table.jsonl', agent: 'codex', title: 'Reservation table and migration', days: 2, workspace: PROJECT_PATH,
    messages: [
      ['user', 'Add the reservation table for harbor-9k2.1 and prepare harbor-9k2.2.'],
      ['assistant', `The migration is in ${hashOf('migration').slice(0, 10)}. The constraint is called no_overlap. It uses a time range, so overlapping reservations are found by the database.`],
      ['user', 'Does it lock the whole table?'],
      ['assistant', 'Only while the constraint is added. With the 48,120 reservations of the test data, this took 0.4 seconds.'],
    ],
  },
  {
    file: 'cursor/harbor/calendar.jsonl', agent: 'cursor', title: 'Calendar colours', days: 12, workspace: PROJECT_PATH,
    messages: [
      ['user', 'The reservation calendar is hard to read in the light theme.'],
      ['assistant', 'Free berths and reservations have almost the same colour there. I will take the colours from the theme.'],
    ],
  },
  {
    file: 'claude/marina-billing/invoice.jsonl', agent: 'claude_code', title: 'Invoice for a cancelled reservation', days: 40, workspace: '/home/dev/code/marina-billing',
    messages: [
      ['user', 'A cancelled reservation still gets an invoice.'],
      ['assistant', 'The export reads all reservations of the month. I will leave out the cancelled ones, as harbor-9k2.2 does in the other project.'],
    ],
  },
]

const DAY = 86_400_000

/** All words have to be in the message. A text in quotes counts as one word. */
function words(query: string): string[] {
  return [...query.toLowerCase().matchAll(/"([^"]+)"|[^\s"]+/g)].map(match => match[1] ?? match[0])
}

function snippet(text: string, wanted: string[]): string {
  const at = Math.max(0, text.toLowerCase().indexOf(wanted[0]) - 60)
  const part = text.slice(at, at + 180)
  const pattern = wanted.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  return `${at > 0 ? '…' : ''}${part.replace(new RegExp(pattern, 'gi'), '**$&**')}`
}

/** The settings that an earlier session would have saved. */
export function seedSessionSearch({ sessions }: Pick<DemoOptions, 'sessions'>, storage: Storage = window.localStorage) {
  if (sessions !== 'off') storage.setItem(SESSION_SEARCH_KEY, JSON.stringify({ enabled: true, licenceSeen: true }))
}

type SessionHandlers = Pick<CommandHandlers, 'getCassStatus' | 'searchSessions' | 'readSessionMessages' | 'buildSessionIndex'>

/** Answers as src-tauri/src/cass does. */
export function createSessionHandlers({ sessions, delay }: Pick<DemoOptions, 'sessions' | 'delay'>): SessionHandlers {
  // `off` is a computer on which nothing was done yet.
  let isInstalled = sessions !== 'not-installed' && sessions !== 'off'
  let index: CassStatus['index'] = !isInstalled || sessions === 'no-index' ? 'missing' : sessions === 'old' ? 'old' : 'ready'
  let since: number | null = null
  const error = (kind: CassError['kind'], message: string, hint: string | null = null) => fail({ kind, message, hint })

  return {
    getCassStatus: () => {
      if (!isInstalled) {
        // Found at the next look, as after an installation in between.
        isInstalled = true
        return error('not_installed', 'CASS was not found where this project is.')
      }
      return {
        version: '0.12.0', index, indexed_at: index === 'missing' ? null : NOW - (index === 'old' ? 9 : 0.1) * DAY,
        agents: ['claude_code', 'codex', 'cursor', 'opencode'], advice: null,
        building_for: since === null ? null : Math.floor((Date.now() - since) / 1000),
      }
    },
    buildSessionIndex: async () => {
      since = Date.now()
      await new Promise(resolve => setTimeout(resolve, 1_000 + delay))
      since = null
      if (sessions === 'failing') return error('other', 'There is not enough free disk space.')
      index = 'ready'
      return null
    },
    searchSessions: (path, { text, agent, days, this_project: here, limit, cursor }) => {
      if (sessions === 'failing') return error('maintenance', 'The index was written by another version.', 'Run cass doctor in a terminal.')
      const none = { hits: [], total: null, total_is_minimum: false, next_cursor: null, timed_out: false, is_loose: false }
      if (sessions === 'slow') return { ...none, timed_out: true }
      const wanted = words(text)
      const hits = SESSIONS.flatMap((session): SessionHit[] => {
        if ((here && session.workspace !== path) || (agent && session.agent !== agent) || (days && session.days > days)) return []
        return session.messages.flatMap(([, message], at) => (wanted.every(word => message.toLowerCase().includes(word)) ? [{
          source_path: `/home/dev/sessions/${session.file}`, source_id: 'local', conversation_id: null, message_index: at,
          agent: session.agent, title: session.title, snippet: snippet(message, wanted), text: message,
          workspace: session.workspace ?? null, created_at: NOW - session.days * DAY, is_remote: false,
        }] : []))
      })
      const from = Number(cursor ?? 0)
      const next = from + limit < hits.length ? String(from + limit) : null
      return { ...none, hits: hits.slice(from, from + limit), total: hits.length, next_cursor: next }
    },
    readSessionMessages: (_path, { source_path: file, message_index: at }) => {
      const session = SESSIONS.find(entry => file.endsWith(entry.file))
      if (!session) return error('not_found', 'The session was not found.')
      return session.messages
        .map(([role, text], index): SessionMessage => ({ index, role, text, is_hit: index === at }))
        .slice(Math.max(0, at - 5), at + 6)
    },
  }
}
