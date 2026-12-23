import type { FilePatch, LinkedCommit, LinkedCommits, LinkedPullRequests, PullRequest, TraceError } from '../../../bindings'

export const HASH = '4c1f0aa963'.padEnd(40, '0')

export const commit = (patch: Partial<LinkedCommit> = {}): LinkedCommit => ({
  hash: HASH, subject: 'Reject overlapping reservations', body: '', author: 'Maya', date: '2026-11-05T10:00:00Z', is_merge: false,
  reasons: [{ kind: 'issue_id', id: 'harbor-1.2', place: 'message' }], ...patch,
})

export const commits = (list: LinkedCommit[], patch: Partial<LinkedCommits> = {}): LinkedCommits => ({
  commits: list, total: list.length, capped: false, beads_error: null, other_pull_request: null, ...patch,
})

export const pull = (patch: Partial<PullRequest> = {}): PullRequest => ({
  number: 48, title: 'No double bookings', state: 'merged', url: 'https://github.com/acme/harbor/pull/48', author: 'maya',
  branch: 'fix/overlap', base: 'main', created_at: '2026-11-04T10:00:00Z', merged_at: '2026-11-05T11:00:00Z',
  additions: 21, deletions: 3, changed_files: 2, reasons: [{ kind: 'issue_id', id: 'harbor-1.2', place: 'description' }], ...patch,
})

export const pulls = (list: PullRequest[], patch: Partial<LinkedPullRequests> = {}): LinkedPullRequests => ({
  repository: 'acme/harbor', fork_of: null, pull_requests: list, capped: false, ...patch,
})

export const problem = (kind: TraceError['kind'], message: string, detail: string | null = null): TraceError => ({ kind, message, detail })

/** A patch with one hunk per text. Lines start with "+", "-" or a space. */
export function patch(...hunks: string[]): FilePatch {
  const parsed = hunks.map((text, i) => {
    let [oldLine, newLine] = [i * 100 + 1, i * 100 + 1]
    return {
      old_start: oldLine, new_start: newLine, heading: '',
      lines: text.split('\n').map(line => ({
        kind: line[0] === '+' ? 'added' as const : line[0] === '-' ? 'removed' as const : 'context' as const,
        old_line: line[0] === '+' ? null : oldLine++,
        new_line: line[0] === '-' ? null : newLine++,
        text: line.slice(1), cut_chars: 0, no_newline: false,
      })),
    }
  })
  const count = parsed.reduce((sum, hunk) => sum + hunk.lines.length, 0)
  return { hunks: parsed, shown_lines: count, total_lines: count, incomplete: false }
}
