import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { SearchResult, WorkspaceContext } from '../bindings'
import { commands, unwrap } from '../ipc'
import { errorMessage } from '../lib/errorMessage'
import { searchWords, similarTitles } from '../lib/similarTitles'
import { titleProblem, toNewIssue, type IssueDraft } from '../stores/newIssue'
import { useDebounced } from './useIssueSearch'

/** Labels that say in which branch, worktree and repository an issue was written. */
export function contextLabels(context: WorkspaceContext | null): string[] {
  if (!context) return []
  const { branch, label_branch, label_worktree, label_repo } = context
  return [
    branch && branch !== 'unknown' ? label_branch : '',
    label_worktree === 'worktree:unknown' ? '' : label_worktree,
    label_repo === 'repo:unknown' ? '' : label_repo,
  ].filter(Boolean)
}

export interface SaveProblem {
  message: string
  /** The answer got lost, so the issue may exist. Trying again could create it twice. */
  mayExist: boolean
}

/** The user must know whether to try again. */
export function describeSaveProblem({ message, mayExist }: SaveProblem): string {
  return mayExist
    ? `No answer came back (${message}). The issue may have been created. Look for it before you try again. Your text is kept.`
    : `Not created: ${message} Your text is kept.`
}

/** Whether bd may have done its work although its answer did not arrive. */
export const isAnswerLost = (message: string) => /uncertain|timed? ?out|connection|error sending request/i.test(message)

/**
 * What every form for new issues shares: checking the title and creating the issue once.
 * The caller keeps the draft, so that it survives a closed form and a failed save.
 */
export function useIssueForm(project: string | null, draft: IssueDraft) {
  const [showProblem, setShowProblem] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<SaveProblem | null>(null)
  const busy = useRef(false)
  const problem = titleProblem(draft.title)

  /** Resolves to the id of the new issue, or null when there is none. */
  const submit = async (latest = draft): Promise<string | null> => {
    // State is too late for a second Enter in the same moment.
    if (busy.current || !project) return null
    setShowProblem(true)
    if (titleProblem(latest.title)) return null
    busy.current = true
    setSaving(true)
    setFailure(null)
    try {
      const id = await unwrap(commands.createIssue(project, toNewIssue(latest)))
      setShowProblem(false)
      return id
    } catch (error) {
      const message = errorMessage(error)
      setFailure({ message, mayExist: isAnswerLost(message) })
      return null
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const reset = () => { setShowProblem(false); setFailure(null) }

  // An empty title only needs a word after the user tried to save it.
  return { submit, reset, saving, failure, titleError: showProblem || draft.title.trim() !== '' ? problem : null }
}

/** Issues that may be about the same thing. The backend searches; the project is not loaded for it. */
export function useSimilarIssues(project: string | null, title: string): SearchResult[] {
  const words = useDebounced(searchWords(title).join(' '), 300)
  const { data } = useQuery({
    queryKey: ['search', project, 'similar', words],
    queryFn: async () => (await Promise.all(words.split(' ').map(word => unwrap(commands.searchTasks(project!, word))))).flat(),
    enabled: project !== null && words.includes(' '),
    staleTime: 30_000,
  })
  return data ? similarTitles(title, data) : []
}
