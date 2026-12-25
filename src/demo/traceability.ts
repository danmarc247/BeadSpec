import type {
  ChangedFile, FilePatch, LinkedCommit, LinkedPullRequests, LinkReason, PullRequest, TraceErrorKind, TraceSubject,
} from '../bindings'
import { hoursAgo } from './data'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import type { DemoProject } from './project'

// The invented history of the Harbor project: commits, pull requests and their diffs.

/** Lines start with "+", "-" or a space, as in a patch. */
interface DemoHunk { old: number; new: number; heading?: string; lines: string }
interface DemoFile extends Partial<ChangedFile> { path: string; hunks?: DemoHunk[]; total?: number }
interface DemoCommit {
  id: string
  hours: number
  author: string
  subject: string
  body?: string
  isMerge?: boolean
  /** The issues its message names. */
  issues: string[]
  files: DemoFile[]
}

const COMMITS: DemoCommit[] = [
  {
    id: 'merge', hours: 1.5, author: 'Maya', isMerge: true, issues: ['harbor-9k2.2'],
    subject: 'Merge pull request #48 from harbor/feat/reservation-conflicts',
    body: 'Reject overlapping reservations (harbor-9k2.2)',
    files: [],
  },
  {
    id: 'conflict', hours: 2.5, author: 'Maya', issues: ['harbor-9k2.2'],
    subject: 'Reject overlapping reservations',
    body: 'The browser check cannot see what another clerk does at the same moment.\nLet the database refuse the second one and answer with a 409.\n\nRefs: harbor-9k2.2',
    files: [
      {
        path: 'src/api/reservations.ts',
        hunks: [
          {
            old: 1, new: 1,
            lines: ` import { withTransaction } from '../db/transaction'
-import { insertReservation } from '../db/reservations'
+import { findOverlap, insertReservation } from '../db/reservations'
+import { mapConstraintError } from './errors'
 import type { ReservationInput } from './types'`,
          },
          {
            old: 38, new: 39, heading: 'export async function createReservation(input: ReservationInput) {',
            lines: ` export async function createReservation(input: ReservationInput) {
   const during = formatRange(input.from, input.to)
-  const taken = await isTaken(input.berthId, during)
-  if (taken) throw new Error('Berth is taken')
-  return insertReservation(input, during)
+  try {
+    return await withTransaction(tx => insertReservation(tx, input, during))
+  } catch (error) {
+    // Touching ranges are fine; the constraint only refuses a real overlap.
+    const conflict = await findOverlap(input.berthId, during)
+    throw mapConstraintError(error, conflict)
+  }
 }`,
          },
        ],
      },
      {
        path: 'src/api/errors.ts',
        hunks: [{
          old: 14, new: 14,
          lines: ` }
 
+/** Turns the database's refusal into an answer that names the other reservation. */
+export function mapConstraintError(error: unknown, conflict: Reservation | null) {
+  if (!isExclusionViolation(error)) return error
+  return new HttpError(409, 'berth_taken', { conflict })
+}
+
 export class HttpError extends Error {
   constructor(readonly status: number, code: string, readonly details = {}) {`,
        }],
      },
      {
        path: 'src/db/reservations.ts', old_path: 'src/db/reservationStore.ts', status: 'renamed',
        hunks: [{
          old: 61, new: 61, heading: 'export async function insertReservation(tx: Transaction) {',
          lines: `   return row
 }
 
-export async function isTaken(berthId: string, during: string) {
-  return (await countOverlaps(berthId, during)) > 0
+export async function findOverlap(berthId: string, during: string) {
+  return db.one(sql\`select * from reservation
+    where berth_id = \${berthId} and during && \${during}\`)
 }`,
        }],
      },
      { path: 'docs/images/berth-conflict.png', status: 'added', is_binary: true },
      { path: 'scripts/check-overlaps.sh', mode_change: '100644 → 100755' },
      {
        path: 'test/fixtures/reservations.json', status: 'added', additions: 48_120, total: 48_120,
        hunks: [{ old: 0, new: 1, lines: ['+[', ...Array.from({ length: 1999 }, (_, i) => `+  { "berth": "B${i % 40}", "from": "10:00", "to": "12:00" },`)].join('\n') }],
      },
    ],
  },
  {
    id: 'migration', hours: 30, author: 'Maya', issues: ['harbor-9k2.1', 'harbor-9k2.2'],
    subject: 'Add reservation table with an overlap constraint (harbor-9k2.1)',
    body: 'Prepares harbor-9k2.2.',
    files: [{
      path: 'migrations/0042_reservation.sql', status: 'added',
      hunks: [{
        old: 0, new: 1,
        lines: `+CREATE TABLE reservation (
+  id uuid PRIMARY KEY,
+  berth_id uuid NOT NULL REFERENCES berth,
+  during tstzrange NOT NULL,
+  CONSTRAINT no_overlap EXCLUDE USING gist (berth_id WITH =, during WITH &&)
+);`,
      }],
    }],
  },
  {
    id: 'proposal', hours: 72, author: 'Jonas', issues: [],
    subject: 'Propose berth reservations',
    files: [{
      path: 'openspec/changes/add-berth-reservations/proposal.md', status: 'added',
      hunks: [{ old: 0, new: 1, lines: '+# Berth reservations\n+\n+Clerks reserve berths in the app instead of on paper.' }],
    }],
  },
  {
    id: 'soap', hours: 200, author: 'Maya', issues: ['harbor-m9s'],
    subject: 'Remove the legacy SOAP endpoint (harbor-m9s)',
    files: [{
      path: 'src/legacy/soap.ts', status: 'deleted',
      hunks: [{ old: 1, new: 0, lines: '-export function soapEnvelope(body: string) {\n-  return `<Envelope>${body}</Envelope>`\n-}' }],
    }],
  },
]
// A merge brings in what its branch changed.
COMMITS[0].files = COMMITS[1].files

/** Looks like a real hash and is the same on every run. */
export function hashOf(id: string): string {
  let seed = 7
  for (const char of id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0
  return Array.from({ length: 40 }, () => (seed = (seed * 1103515245 + 12345) >>> 0, (seed >>> 16) % 16).toString(16)).join('')
}

/** Extra commits that name harbor-9k2.2, for a long list. */
const generated = (count: number): DemoCommit[] => Array.from({ length: count }, (_, i) => ({
  id: `g${i}`, hours: 40 + i, author: 'Jonas', issues: ['harbor-9k2.2'],
  subject: `Tidy the reservation tests, part ${i + 1} (harbor-9k2.2)`,
  files: [{ path: `test/reservations-${i + 1}.test.ts`, hunks: [{ old: 1, new: 1, lines: '-test.todo("overlap")\n+test("overlap", checkOverlap)' }] }],
}))

function patchOf({ hunks = [], total }: DemoFile): FilePatch {
  const parsed = hunks.map(hunk => {
    let [oldLine, newLine] = [hunk.old, hunk.new]
    return {
      old_start: hunk.old,
      new_start: hunk.new,
      heading: hunk.heading ?? '',
      lines: hunk.lines.split('\n').map(line => {
        const kind = line[0] === '+' ? 'added' as const : line[0] === '-' ? 'removed' as const : 'context' as const
        return {
          kind,
          old_line: kind === 'added' ? null : oldLine++,
          new_line: kind === 'removed' ? null : newLine++,
          text: line.slice(1),
          cut_chars: 0,
          no_newline: false,
        }
      }),
    }
  })
  const shown = parsed.reduce((sum, hunk) => sum + hunk.lines.length, 0)
  return { hunks: parsed, shown_lines: shown, total_lines: total ?? shown, incomplete: false }
}

function fileOf({ hunks: _hunks, total: _total, ...file }: DemoFile, patch: FilePatch): ChangedFile {
  const count = (kind: string) => patch.hunks.flatMap(hunk => hunk.lines).filter(line => line.kind === kind).length
  return {
    old_path: null, status: 'modified', is_binary: false, mode_change: null,
    additions: count('added'), deletions: count('removed'), ...file,
  }
}

// Every pull request shows the files of this commit.
const PULL_FILES = COMMITS[1].files
const pullCount = (key: 'additions' | 'deletions') =>
  PULL_FILES.map(file => fileOf(file, patchOf(file))[key]).reduce((sum, count) => sum + count, 0)

const REPOSITORY = 'harbor-marina/harbor'
const pull = (number: number, title: string, hours: number, patch: Partial<PullRequest>): PullRequest => ({
  number, title, state: 'open', url: `https://github.com/${REPOSITORY}/pull/${number}`, author: 'maya', branch: 'main', base: 'main',
  created_at: hoursAgo(hours), merged_at: null, additions: pullCount('additions'), deletions: pullCount('deletions'),
  changed_files: PULL_FILES.length, reasons: [], ...patch,
})
const names = (id: string, place: 'title' | 'description'): LinkReason => ({ kind: 'issue_id', id, place })
const PULLS: { issues: string[]; pull: PullRequest }[] = [
  {
    issues: ['harbor-9k2.3'],
    pull: pull(51, 'Search reservations by vessel and date', 1, {
      state: 'draft', author: 'jonas', branch: 'feat/reservation-search', reasons: [names('harbor-9k2.3', 'description')],
    }),
  },
  {
    issues: ['harbor-9k2.2'],
    pull: pull(48, 'Reject overlapping reservations', 5, {
      state: 'merged', merged_at: hoursAgo(1.5), branch: 'feat/reservation-conflicts',
      reasons: [names('harbor-9k2.2', 'description'), { kind: 'commit', hash: hashOf('conflict') }],
    }),
  },
  {
    issues: ['harbor-9k2.1'],
    pull: pull(45, 'Reservation table (harbor-9k2.1)', 40, {
      state: 'merged', merged_at: hoursAgo(28), branch: 'feat/reservation-table', reasons: [names('harbor-9k2.1', 'title')],
    }),
  },
]

const GH_PROBLEMS: Record<Exclude<DemoOptions['gh'], 'on'>, [TraceErrorKind, string, string | null]> = {
  missing: ['gh_missing', 'Install the GitHub CLI (gh) to see pull requests here.', null],
  'signed-out': ['signed_out', 'Sign in with “gh auth login” to see pull requests here.', 'To get started with GitHub CLI, please run:  gh auth login'],
  offline: ['offline', 'GitHub cannot be reached right now.', 'error connecting to api.github.com'],
  'not-github': ['not_github', 'Pull requests are read from GitHub only. This project’s remote is git.example.com.', null],
}

type TraceHandlers = Pick<CommandHandlers,
  | 'getGitRefsForIssue' | 'listLinkedCommits' | 'listLinkedPullRequests' | 'getCommitFiles' | 'findCommits' | 'getCommitFilePatch' | 'getPullRequestDiff'>

export function createTraceHandlers({ git, gh, commits: extra }: Pick<DemoOptions, 'git' | 'gh' | 'commits'>, project: DemoProject): TraceHandlers {
  const all = [...COMMITS, ...generated(extra)].sort((a, b) => a.hours - b.hours)
  const needsGit = () => {
    if (git === 'none') fail({ kind: 'not_a_repository', message: 'This project is not in a git repository.', detail: null })
  }
  const needsGh = () => {
    needsGit()
    if (gh === 'on') return
    const [kind, message, detail] = GH_PROBLEMS[gh]
    fail({ kind, message, detail })
  }
  const issuesOf = (subject: TraceSubject) =>
    subject.kind === 'issue' ? [subject.id] : project.labelled(`openspec:${subject.slug}`).map(task => task.id)

  const linked = (subject: TraceSubject): LinkedCommit[] => {
    const ids = issuesOf(subject)
    return all.flatMap(commit => {
      const reasons: LinkReason[] = commit.issues.filter(id => ids.includes(id)).map(id => ({ kind: 'issue_id', id, place: 'message' }))
      const folder = subject.kind === 'change' ? `openspec/changes/${subject.slug}` : null
      if (folder && commit.files.some(file => file.path.startsWith(`${folder}/`))) reasons.push({ kind: 'change_files', folder })
      return reasons.length === 0 ? [] : [{
        hash: hashOf(commit.id), subject: commit.subject, body: commit.body ?? '', author: commit.author,
        date: hoursAgo(commit.hours), is_merge: commit.isMerge ?? false, reasons,
      }]
    })
  }
  const find = (hash: string) => all.find(commit => hashOf(commit.id) === hash)
    ?? fail({ kind: 'failed', message: 'git could not read the history.', detail: `fatal: bad object ${hash}` })

  return {
    getGitRefsForIssue: (_path, id) => {
      const commits = git === 'none' ? [] : linked({ kind: 'issue', id })
      const lines = commits.flatMap(commit => find(commit.hash).files).flatMap(file => file.hunks ?? []).map(hunk => hunk.lines)
      return {
        commits: commits.map(({ hash, subject, date }) => ({ hash, subject, date })),
        branches: id === 'harbor-9k2.2' && commits.length > 0 ? ['fix/harbor-9k2.2-overlaps'] : [],
        diff: lines.join('\n'),
      }
    },
    listLinkedCommits: (_path, subject, offset, limit) => {
      needsGit()
      const found = linked(subject)
      return { commits: found.slice(offset, offset + limit), total: found.length, capped: false, beads_error: null, other_pull_request: null }
    },
    listLinkedPullRequests: (_path, subject): LinkedPullRequests => {
      needsGh()
      const ids = issuesOf(subject)
      return {
        repository: REPOSITORY, fork_of: null, capped: false,
        pull_requests: PULLS.filter(entry => entry.issues.some(id => ids.includes(id))).map(entry => entry.pull),
      }
    },
    findCommits: (_path, hashes) => {
      needsGit()
      return hashes.flatMap(hash => all.find(commit => hashOf(commit.id).startsWith(hash)) ?? []).map(commit => ({
        hash: hashOf(commit.id), subject: commit.subject, body: commit.body ?? '', author: commit.author,
        date: hoursAgo(commit.hours), is_merge: commit.isMerge ?? false, reasons: [],
      }))
    },
    getCommitFiles: (_path, hash) => {
      const { files } = find(hash)
      return { files: files.map(file => fileOf(file, patchOf(file))), total: files.length, incomplete: false }
    },
    getCommitFilePatch: (_path, hash, path) => {
      const file = find(hash).files.find(candidate => candidate.path === path)
      return file ? patchOf(file) : { hunks: [], shown_lines: 0, total_lines: 0, incomplete: false }
    },
    getPullRequestDiff: () => {
      needsGh()
      const patches = PULL_FILES.map(patchOf)
      return { files: PULL_FILES.map((file, i) => fileOf(file, patches[i])), patches, incomplete: false }
    },
  }
}
