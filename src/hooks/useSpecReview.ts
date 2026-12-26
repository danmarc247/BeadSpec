import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { emit, listen } from '@tauri-apps/api/event'
import type { ReviewUpdate, StoredReview } from '../bindings'
import { useToast } from '../stores/toasts'
import { commands, listChanges, unwrap } from '../ipc'
import { onAppEvent } from '../lib/appEvents'
import { errorMessage } from '../lib/errorMessage'
import { isSshProject, isWslProject } from '../lib/projectPath'
import { findQuestions } from '../lib/openspec/openQuestions'
import {
  applyReviewUpdate, orphanedComments, readChange, reviewItems, reviewProgress, type ReviewItem,
} from '../lib/openspec/review'
import { explainItem } from '../lib/openspec/validation'

const changeKey = (project: string, change: string) => ['spec-change', project, change]
const reviewKey = (project: string, change: string) => ['spec-review', project, change]
const planKey = (project: string, change: string) => ['spec-plan', project, change]

/** Everything that is read from the project's openspec folder. */
export const SPEC_QUERY_FAMILIES: ReadonlySet<string> = new Set([
  'openspec-home', 'spec-change', 'spec-plan', 'spec-differences', 'spec-list', 'spec-coverage',
  'openspec-changes', 'openspec-change-summaries', 'openspec-progress', 'openspec-artifact', 'openspec-doc',
  'unseen-plans', 'openspec-presets', 'openspec-lifecycle', 'openspec-lifecycle-actions',
])

/** Reload everything that comes from the project's openspec folder. */
export const invalidateSpecs = (client: QueryClient, project: string) => client.invalidateQueries({
  predicate: ({ queryKey: [family, owner] }) => owner === project && SPEC_QUERY_FAMILIES.has(String(family)),
})

/** Follows edits by agents, editors and other windows. */
export function useSpecEvents(project: string) {
  const client = useQueryClient()
  const [fallback, setFallback] = useState(false)
  const remote = isSshProject(project)
  useEffect(() => {
    if (remote) return
    let active = true
    const status = listen<[string, boolean]>('openspec_watch_status', ({ payload: [owner, polling] }) => {
      if (active && owner === project) setFallback(polling)
    })
    void status.then(() => { if (active) return emit('openspec_watch_query') }).catch(() => { if (active) setFallback(true) })
    return () => {
      active = false
      void status.then(stop => stop()).catch(() => {})
    }
  }, [project, remote])
  useEffect(() => {
    if (!remote && !fallback) return
    const refresh = () => {
      if (!document.hidden && !client.isFetching({ queryKey: ['openspec-change-summaries', project] })) {
        void invalidateSpecs(client, project)
      }
    }
    const timer = setInterval(refresh, 15_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [client, project, remote, fallback])
  useEffect(() => {
    const stops = [
      onAppEvent<{ project: string }>('changes_list_changed', payload => {
        if (payload.project === project) void invalidateSpecs(client, project)
      }),
      onAppEvent<{ project: string; change: string }>('spec_review_changed', payload => {
        if (payload.project === project) void client.invalidateQueries({ queryKey: reviewKey(project, payload.change) })
      }),
    ]
    return () => stops.forEach(stop => stop())
  }, [client, project])
  if (remote || fallback) return 'Checks every 15 seconds'
  return isWslProject(project) ? 'Checks in WSL every 2 seconds' : 'Watching for edits'
}

/** A change's specs and documents, the review so far, and the open questions. */
export function useChangeReview(project: string, change: string) {
  const source = useQuery({
    queryKey: changeKey(project, change),
    queryFn: () => unwrap(commands.readChangeSource(project, change)),
  })
  const stored = useQuery({
    queryKey: reviewKey(project, change),
    queryFn: () => unwrap(commands.getSpecReview(project, change)),
  })
  const parsed = useMemo(() => source.data && readChange(source.data), [source.data])
  const questions = useMemo(
    () => source.data?.documents.flatMap(({ path, text }) => findQuestions(path, text)) ?? [], [source.data])
  const review = stored.data?.review
  const items = useMemo(() => (parsed && review ? reviewItems(parsed, review) : []), [parsed, review])
  const orphans = useMemo(() => (parsed && review ? orphanedComments(parsed, review) : []), [parsed, review])
  const progress = useMemo(() => reviewProgress(items), [items])
  return {
    source: source.data, change: parsed, storedReview: review, items, orphans, progress, questions,
    damagedCopy: stored.data?.damaged_copy ?? null,
    isLoading: source.isPending || stored.isPending,
    error: source.error ?? stored.error,
    retry: () => { void source.refetch(); void stored.refetch() },
  }
}

export type ChangeReview = ReturnType<typeof useChangeReview>

/** Decisions about a change. They show at once and are saved in order. */
export function useReviewActions(project: string, change: string) {
  const client = useQueryClient()
  const { toast } = useToast()
  const key = useMemo(() => reviewKey(project, change), [project, change])
  const waiting = useRef(0)
  /** Acceptances of this session, so that undo can bring back the one before. */
  const history = useRef<{ key: string; before: ReviewItem['acceptance'] }[]>([])

  const { mutateAsync } = useMutation({
    scope: { id: key.join('\n') },
    mutationFn: (update: ReviewUpdate) => unwrap(commands.updateSpecReview(project, change, update)),
    onMutate: update => {
      waiting.current++
      void client.cancelQueries({ queryKey: key })
      client.setQueryData<StoredReview>(key, old => old && { ...old, review: applyReviewUpdate(old.review, update) })
    },
    onSettled: (result, error) => {
      waiting.current--
      if (error) {
        toast(`Could not save the review: ${errorMessage(error, 'Unknown error')}`)
        void client.invalidateQueries({ queryKey: key })
      } else if (result && waiting.current === 0) client.setQueryData(key, result)
    },
  })
  const update = useCallback((value: ReviewUpdate) => mutateAsync(value).then(() => true, () => false), [mutateAsync])

  const accept = useCallback((item: ReviewItem) => {
    if (item.state === 'accepted') return
    history.current.push({ key: item.key, before: item.acceptance })
    void update({
      action: 'set_acceptance', requirement: item.key,
      acceptance: { hash: item.hash, text: item.requirement.text, at: Math.floor(Date.now() / 1000) },
    })
  }, [update])

  /** Take back one acceptance. */
  const withdraw = useCallback((item: ReviewItem) => {
    const at = history.current.map(entry => entry.key).lastIndexOf(item.key)
    const [entry] = at < 0 ? [] : history.current.splice(at, 1)
    void update({ action: 'set_acceptance', requirement: item.key, acceptance: entry?.before ?? null })
  }, [update])

  /** Take back the last acceptance of this session. Returns its key. */
  const undo = useCallback((): string | null => {
    const entry = history.current.pop()
    if (!entry) return null
    void update({ action: 'set_acceptance', requirement: entry.key, acceptance: entry.before })
    return entry.key
  }, [update])

  return useMemo(() => ({ update, accept, withdraw, undo }), [update, accept, withdraw, undo])
}

export type ReviewActions = ReturnType<typeof useReviewActions>

/** Where the change stands according to the OpenSpec CLI. */
export const useChangePlan = (project: string, change: string) => useQuery({
  queryKey: planKey(project, change),
  queryFn: () => unwrap(commands.getChangePlan(project, change)),
  retry: false,
})

/** The files with the tasks of a change, from its folder. `undefined` while the list of changes loads. */
export function useTaskFiles(project: string | null, change: string): string[] | undefined {
  const { data, error } = useQuery({ queryKey: ['openspec-changes', project], queryFn: () => listChanges(project!), enabled: !!project })
  return error && !data ? ['tasks.md'] : data && (data.find(({ name }) => name === change)?.task_files ?? [])
}

/** Where the tasks and the issues of a change disagree. Compared again when either of them changes. */
export const usePlanDifferences = (project: string, change: string) => useQuery({
  queryKey: ['spec-differences', project, change],
  queryFn: () => unwrap(commands.listPlanDifferences(project, change)),
})

/** Validation of exactly the text on screen: an edit makes a new query. */
export function useChangeValidation(project: string, { source }: Pick<ChangeReview, 'source'>) {
  const change = source?.change ?? ''
  const version = source?.capabilities.flatMap(({ delta, main }) => [delta.hash, main?.hash ?? ''])
  const query = useQuery({
    queryKey: ['spec-validation', project, change, version, source?.documents.map(document => document.hash)],
    queryFn: () => unwrap(commands.validateSpecs(project, { kind: 'change', name: change })),
    enabled: !!source && !source.is_archived,
    staleTime: Infinity,
    retry: false,
    placeholderData: previous => previous,
  })
  const issues = useMemo(() => query.data?.items.flatMap(explainItem) ?? [], [query.data])
  return { issues, isChecking: query.isFetching, isChecked: query.isSuccess && !query.isPlaceholderData, error: query.error, retry: query.refetch }
}

export type ChangeValidation = ReturnType<typeof useChangeValidation>
