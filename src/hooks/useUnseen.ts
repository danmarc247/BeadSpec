import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { UnseenIssue, UnseenIssues, UnseenPlan } from '../bindings'
import { useToast } from '../components/ui/useToast'
import { useFeatureFlag } from '../contexts/SettingsContext'
import { commands, unwrap } from '../ipc'
import { errorMessage } from '../lib/errorMessage'
import { isWebCompanionBrowser } from '../lib/ipcTransport'
import { oncePer } from '../lib/oncePer'
import { addIssueNews, addPlanNews, type IssueNews, type PlanNews } from '../lib/unseen'
import { useActiveProject, useHasBeads } from './useProject'

/** An issue or plan counts as seen after it was on screen this long. */
export const LOOK_MS = 1_500
/** Signs of the user are passed on at most this often. */
const SIGN_MS = 60_000
const UNDO_MS = 8_000

const issuesKey = (project: string | null) => ['unseen-issues', project]
const plansKey = (project: string | null) => ['unseen-plans', project]

const NO_ISSUES: ReadonlyMap<string, UnseenIssue> = new Map()
const NO_PLANS: ReadonlyMap<string, UnseenPlan> = new Map()

const issuesById = oncePer((issues: UnseenIssue[]): ReadonlyMap<string, UnseenIssue> => new Map(issues.map(issue => [issue.id, issue])))

function useUnseenIssuesQuery() {
  const project = useActiveProject()
  const hasBeads = useHasBeads()
  return useQuery({
    queryKey: issuesKey(project),
    queryFn: () => unwrap(commands.getUnseenIssues(project!)),
    enabled: !isWebCompanionBrowser() && project !== null && hasBeads,
    staleTime: 30_000,
  })
}

/** The issues that changed since the user last looked at them, by id. */
export function useUnseenIssues() {
  const { data } = useUnseenIssuesQuery()
  const issues = data?.issues
  return { byId: issues?.length ? issuesById(issues) : NO_ISSUES, isKnown: data !== undefined }
}

/** What was finished, started and added since the last visit. Null during the first one. */
export const useSinceVisit = () => useUnseenIssuesQuery().data?.visit ?? null

/** The plans that changed since the user last looked at them, by slug. */
export function useUnseenPlans(): ReadonlyMap<string, UnseenPlan> {
  const project = useActiveProject()
  const openspec = useFeatureFlag('openspec')
  const { data } = useQuery({
    queryKey: plansKey(project),
    queryFn: () => unwrap(commands.getUnseenPlans(project!)),
    enabled: !isWebCompanionBrowser() && project !== null && openspec,
    staleTime: 30_000,
  })
  return useMemo(() => (data?.length ? new Map(data.map(plan => [plan.slug, plan])) : NO_PLANS), [data])
}

const refresh = (client: QueryClient, project: string) => Promise.all([
  client.invalidateQueries({ queryKey: issuesKey(project) }),
  client.invalidateQueries({ queryKey: plansKey(project) }),
])

/** Runs `look` once something was in front of the user for a moment: the window visible and in use. */
function useLook(isWanted: boolean, key: string, look: () => void) {
  const latest = useRef(look)
  useEffect(() => { latest.current = look })
  useEffect(() => {
    if (!isWanted) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = () => {
      clearTimeout(timer)
      if (document.visibilityState === 'visible' && document.hasFocus()) timer = setTimeout(() => latest.current(), LOOK_MS)
    }
    update()
    window.addEventListener('focus', update)
    window.addEventListener('blur', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', update)
      window.removeEventListener('blur', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [isWanted, key])
}

/**
 * What is new about the open item. It is marked as seen after a moment, and what was new stays
 * on the page until the user leaves it.
 */
function useOpenNews<News>(key: string, current: News | null, add: (before: News | null, later: News | null) => News | null, see: () => Promise<unknown>) {
  const [seen, setSeen] = useState<{ key: string; news: News } | null>(null)
  const before = seen?.key === key ? seen.news : null
  const news = add(before, current)
  useLook(current !== null, key, () => {
    if (news) setSeen({ key, news })
    see().catch((error: unknown) => console.warn('[unseen] could not mark as seen:', errorMessage(error)))
  })
  return news
}

export function useOpenIssueNews(id: string): IssueNews | null {
  const client = useQueryClient()
  const project = useActiveProject()
  const current = useUnseenIssues().byId.get(id) ?? null
  return useOpenNews<IssueNews>(`${project}\n${id}`, current, addIssueNews, async () => {
    if (!project) return
    const queryKey = issuesKey(project)
    // An answer that is on its way does not know yet that this was seen.
    await client.cancelQueries({ queryKey })
    client.setQueryData<UnseenIssues>(queryKey, old => old && { ...old, issues: old.issues.filter(issue => issue.id !== id) })
    await unwrap(commands.markSeen(project, [id], []))
    await client.invalidateQueries({ queryKey })
  })
}

export function useOpenPlanNews(project: string, slug: string): PlanNews | null {
  const client = useQueryClient()
  const current = useUnseenPlans().get(slug) ?? null
  return useOpenNews<PlanNews>(`${project}\n${slug}`, current, addPlanNews, async () => {
    const queryKey = plansKey(project)
    await client.cancelQueries({ queryKey })
    client.setQueryData<UnseenPlan[]>(queryKey, old => old?.filter(plan => plan.slug !== slug))
    await unwrap(commands.markSeen(project, [], [slug]))
    await client.invalidateQueries({ queryKey })
  })
}

/** Marks every issue and plan of the project as seen, with a way back in the message. */
export function useMarkAllSeen(): () => Promise<void> {
  const client = useQueryClient()
  const project = useActiveProject()
  const openspec = useFeatureFlag('openspec')
  const { toast } = useToast()

  return useCallback(async () => {
    if (!project) return
    const undo = async () => {
      try {
        if (!await unwrap(commands.undoMarkAllSeen(project))) toast('The marks could not be brought back.')
      } catch (error) {
        toast(`Could not undo: ${errorMessage(error)}`)
      }
      await refresh(client, project)
    }
    try {
      await unwrap(commands.markAllSeen(project, openspec))
      toast('Everything is marked as seen', { undoFn: () => void undo(), duration: UNDO_MS })
    } catch (error) {
      toast(`Could not mark everything as seen: ${errorMessage(error)}`)
    }
    await refresh(client, project)
  }, [client, project, openspec, toast])
}

/** Tells the backend that the user is there, so that it can tell one visit from the next. */
export function useVisits() {
  const client = useQueryClient()
  const project = useActiveProject()
  const hasBeads = useHasBeads()

  useEffect(() => {
    if (!project || !hasBeads || isWebCompanionBrowser()) return
    let sentAt = -Infinity
    const sign = () => {
      if (Date.now() - sentAt < SIGN_MS) return
      sentAt = Date.now()
      unwrap(commands.noteVisit(project)).then(
        isNew => { if (isNew) void client.invalidateQueries({ queryKey: issuesKey(project) }) },
        (error: unknown) => console.warn('[unseen] could not note the visit:', errorMessage(error)),
      )
    }
    if (document.hasFocus()) sign()
    const signs = ['focus', 'pointerdown', 'pointermove', 'keydown', 'wheel'] as const
    for (const name of signs) window.addEventListener(name, sign, { passive: true, capture: true })
    return () => { for (const name of signs) window.removeEventListener(name, sign, { capture: true }) }
  }, [client, project, hasBeads])
}
