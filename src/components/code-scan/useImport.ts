import { useEffect, useRef, useState } from 'react'
import type { FindingIssue, ScannedFinding } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'

/** Few enough that the progress moves and Stop works soon. */
const PER_CALL = 5

export interface ImportState {
  running: boolean
  done: number
  total: number
  created: number
  /** Findings that already had an issue, for example from another window. */
  existing: number
  failures: Array<{ finding: ScannedFinding; error: string }>
  stopped: boolean
}

/** Creates the issues in small steps. What is done is reported at once, so stopping loses nothing. */
export function useImport(project: string, labels: readonly string[], onIssues: (issues: Map<string, FindingIssue>) => void) {
  const [state, setState] = useState<ImportState | null>(null)
  const stop = useRef(false)
  // Closing the dialog also ends the import after the current step.
  useEffect(() => () => { stop.current = true }, [])

  const run = async (findings: readonly ScannedFinding[]) => {
    stop.current = false
    let now: ImportState = { running: true, done: 0, total: findings.length, created: 0, existing: 0, failures: [], stopped: false }
    setState(now)
    for (let at = 0; at < findings.length && !stop.current; at += PER_CALL) {
      const step = findings.slice(at, at + PER_CALL)
      const issues = new Map<string, FindingIssue>()
      try {
        const results = await unwrap(commands.importCodeFindings(project, step.map(({ finding }) => finding), [...labels]))
        for (const [i, { key, outcome }] of results.entries()) {
          if (outcome.kind === 'failed') {
            now = { ...now, failures: [...now.failures, { finding: step[i], error: outcome.error }] }
            continue
          }
          issues.set(key, { id: outcome.id, title: step[i].finding.message, status: 'open' })
          now = outcome.kind === 'created' ? { ...now, created: now.created + 1 } : { ...now, existing: now.existing + 1 }
        }
      } catch (error) {
        // Without an answer the rest would most likely fail in the same way.
        now = { ...now, failures: [...now.failures, ...step.map(finding => ({ finding, error: errorMessage(error) }))] }
        stop.current = true
      }
      now = { ...now, done: at + step.length }
      onIssues(issues)
      setState(now)
    }
    setState({ ...now, running: false, stopped: now.done < now.total })
  }

  return { state, run, stop: () => { stop.current = true }, forget: () => setState(null) }
}
