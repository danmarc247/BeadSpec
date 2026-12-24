import { useEffect, useState } from 'react'
import type { SimilarIssue } from '../bindings'
import { commands, unwrap } from '../ipc'
import { useDebounced } from './useIssueSearch'

const NONE: SimilarIssue[] = []
/** Shorter titles cannot be compared, in any language. */
const MIN_LENGTH = 3

/**
 * Issues that may be about the same thing as a title that is being typed. The backend has the
 * index, so this also works in Quick Capture, which loads no issues and has no query client.
 */
export function useSimilarIssues(project: string | null, title: string): SimilarIssue[] {
  const wanted = title.trim().length >= MIN_LENGTH
  // With a space at the end the last word is finished, which the backend takes into account.
  const settled = useDebounced(title.trimStart(), 250)
  const [answer, setAnswer] = useState<{ project: string; issues: SimilarIssue[] } | null>(null)

  useEffect(() => {
    if (!project || settled.trim().length < MIN_LENGTH) return
    let isOld = false
    unwrap(commands.findSimilarIssues(project, settled)).then(
      issues => { if (!isOld) setAnswer({ project, issues }) },
      // Only a hint: creating the issue still works, and says what is wrong if it does not.
      () => { if (!isOld) setAnswer(null) },
    )
    return () => { isOld = true }
  }, [project, settled])

  // The last answer stays until the next one is there, so that the list does not flicker.
  return wanted && answer?.project === project ? answer.issues : NONE
}
