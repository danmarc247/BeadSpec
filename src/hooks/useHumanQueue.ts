import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../ipc'
import { errorMessage } from '../lib/errorMessage'
import { useTextDrafts } from '../stores/textDrafts'
import { invalidateProjectData } from './projectInvalidation'
import { useActiveProject } from './useProject'

/** The fields used from `bd human list --json`. bd leaves out an empty description. */
interface HumanIssue {
  id: string
  title: string
  description?: string
}

export type HumanQueueAction = 'answer' | 'dismiss'

export interface HumanQueueItem extends HumanIssue {
  /** The answer typed so far. It is kept until bd has accepted it. */
  draft: string
  running: HumanQueueAction | null
  error: { action: HumanQueueAction; message: string } | null
  /** Closed or answered somewhere else. Only listed because there is unsent text. */
  gone: boolean
}

export interface HumanQueue {
  items: HumanQueueItem[]
  /** The list could not be refreshed and may be out of date. */
  stale: boolean
  setDraft: (id: string, text: string) => void
  /** Adds the draft as a comment and closes the issue. Resolves to whether bd accepted it. */
  answer: (id: string) => Promise<boolean>
  /** Closes the issue without an answer. */
  dismiss: (id: string) => Promise<boolean>
}

const POLL_MS = 60_000

type ActionState = { action: HumanQueueAction; error: string | null }

const isBdMissing = (error: unknown) => errorMessage(error).includes('bd CLI not found')

async function listHumanIssues(project: string): Promise<HumanIssue[]> {
  // bd prints null, not [], when nothing is waiting.
  return (JSON.parse(await unwrap(commands.bdHumanList(project))) as HumanIssue[] | null) ?? []
}

/** Issues that wait for a human decision. Use it once: the running actions are part of its state. */
export function useHumanQueue(): HumanQueue {
  const project = useActiveProject()
  const client = useQueryClient()
  const drafts = useTextDrafts(s => s.drafts)
  const storeDraft = useTextDrafts(s => s.setDraft)
  const [actions, setActions] = useState<Record<string, ActionState | undefined>>({})

  const queryKey = ['human-queue', project]
  const { data: waiting, isError } = useQuery({
    queryKey,
    queryFn: () => listHumanIssues(project!),
    enabled: !!project,
    refetchInterval: query => isBdMissing(query.state.error) ? false : POLL_MS,
  })

  const prefix = `answer\n${project}\n`

  const toItem = (issue: HumanIssue, gone: boolean): HumanQueueItem => {
    const key = prefix + issue.id
    const state = actions[key]
    return {
      ...issue,
      draft: drafts[key] ?? '',
      running: state && state.error === null ? state.action : null,
      error: state && state.error !== null ? { action: state.action, message: state.error } : null,
      gone,
    }
  }

  const waitingIds = new Set(waiting?.map(issue => issue.id))
  const unsent = waiting === undefined ? [] : Object.keys(drafts)
    .filter(key => key.startsWith(prefix))
    .map(key => key.slice(prefix.length))
    .filter(id => !waitingIds.has(id))

  const run = async (id: string, action: HumanQueueAction, command: (project: string) => Promise<unknown>) => {
    const key = prefix + id
    const current = actions[key]
    if (!project || (current && current.error === null)) return false
    setActions(all => ({ ...all, [key]: { action, error: null } }))
    try {
      await command(project)
    } catch (error) {
      setActions(all => ({ ...all, [key]: { action, error: errorMessage(error) } }))
      // It may have failed because the issue is already closed.
      void client.invalidateQueries({ queryKey })
      return false
    }
    client.setQueryData<HumanIssue[]>(queryKey, issues => issues?.filter(issue => issue.id !== id))
    storeDraft(key, '')
    setActions(all => ({ ...all, [key]: undefined }))
    void invalidateProjectData(client, project)
    return true
  }

  return {
    items: [
      ...(waiting ?? []).map(issue => toItem(issue, false)),
      ...unsent.map(id => toItem({ id, title: id }, true)),
    ],
    stale: isError,
    setDraft: (id, text) => storeDraft(prefix + id, text),
    answer: id => run(id, 'answer', path => unwrap(commands.bdHumanRespond(path, id, (drafts[prefix + id] ?? '').trim()))),
    dismiss: id => run(id, 'dismiss', path => unwrap(commands.bdHumanDismiss(path, id))),
  }
}
