import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import type { ChangedFile, TraceError, TraceErrorKind, TraceSubject } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'

const PAGE = 30
const RECENT = 60_000

export function asTraceError(error: unknown): TraceError {
  if (error !== null && typeof error === 'object' && 'kind' in error && 'message' in error) return error as TraceError
  return { kind: 'failed', message: 'Something went wrong.', detail: errorMessage(error) }
}

/** Without these there is nothing to say about commits or pull requests. */
const NO_GIT: ReadonlySet<TraceErrorKind> = new Set<TraceErrorKind>(['not_a_repository', 'git_missing', 'untrusted_repository'])
export const isWithoutGit = (error: TraceError) => NO_GIT.has(error.kind)

export function useLinkedCommits(project: string, subject: TraceSubject) {
  return useInfiniteQuery({
    queryKey: ['trace-commits', project, subject],
    queryFn: ({ pageParam }) => unwrap(commands.listLinkedCommits(project, subject, pageParam, PAGE)),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.commits.length, 0)
      return last.commits.length > 0 && loaded < last.total ? loaded : undefined
    },
    staleTime: RECENT,
    retry: false,
  })
}

/** Asks GitHub. `commits` are the newest linked ones, or null while they are not known yet. */
export function useLinkedPullRequests(project: string, subject: TraceSubject, commits: string[] | null) {
  return useQuery({
    queryKey: ['trace-pulls', project, subject, commits],
    queryFn: () => unwrap(commands.listLinkedPullRequests(project, subject, commits!)),
    enabled: commits !== null,
    staleTime: RECENT,
    retry: false,
  })
}

/** A commit never changes, so its diff is read once. */
export function useCommitFiles(project: string, hash: string | null) {
  return useQuery({
    queryKey: ['trace-files', project, hash],
    queryFn: () => unwrap(commands.getCommitFiles(project, hash!)),
    enabled: hash !== null,
    staleTime: Infinity,
    retry: false,
  })
}

export function useCommitPatch(project: string, hash: string | null, file: ChangedFile | undefined) {
  return useQuery({
    queryKey: ['trace-patch', project, hash, file?.path],
    queryFn: () => unwrap(commands.getCommitFilePatch(project, hash!, file!.path, file!.old_path)),
    enabled: hash !== null && file !== undefined && !file.is_binary,
    staleTime: Infinity,
    retry: false,
  })
}

export function usePullRequestDiff(project: string, number: number | null) {
  return useQuery({
    queryKey: ['trace-pull-diff', project, number],
    queryFn: () => unwrap(commands.getPullRequestDiff(project, number!)),
    enabled: number !== null,
    staleTime: RECENT,
    retry: false,
  })
}
