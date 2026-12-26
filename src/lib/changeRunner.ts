import type { QueryClient } from '@tanstack/react-query'
import type { ChangeOutcome, IssueChange, IssueState, Task, TaskDetail, TasksResponse } from '../bindings'
import { invalidateProjectData, refreshMentioned } from '../hooks/projectInvalidation'
import { commands, unwrap } from '../ipc'
import { useChangeHistory, type IssueEntry, type ProjectRef } from '../stores/changeHistory'
import { isWebCompanionBrowser } from './ipcTransport'
import { errorMessage } from './errorMessage'
import { noUndoReason, seenIssue, valuesOf, type IssueInfo, type ShownValues } from './issueChanges'
import { issueListKey } from './issueCache'

/** Issues per call: small enough to show progress and to stop soon, and still one read for all of them. */
export const CHUNK = 5

export interface IssueResult {
  issue: IssueInfo
  outcome: ChangeOutcome | { kind: 'not_started' }
}

interface ChangeRequest {
  project: ProjectRef
  issues: readonly IssueInfo[]
  change: IssueChange
  /** Stops before the next group. What is under way finishes. */
  signal?: AbortSignal
  onProgress?: (done: number) => void
}

export interface ChangeRun {
  results: IssueResult[]
  /** What can be taken back, if anything. */
  entry: IssueEntry | null
}

/** The last change or undo of each project that has one under way. */
const running = new Map<string, Promise<unknown>>()

export const isProjectBusy = (project: string) => running.has(project)

/** Resolves when no change or undo is under way in the project. Its connection has to stay open until then. */
export async function whenProjectIsIdle(project: string): Promise<void> {
  while (running.has(project)) await running.get(project)
}

/** Which issues are open, and with that which of them commits still mention, can be different now. */
const movesIssues = ({ kind }: IssueChange) => kind === 'status' || kind === 'release' || kind === 'put_off' || kind === 'close'

/** Changes of one project run in the order they were made, so that each one finds what the last one left. */
export function inTurn<T>(project: string, work: () => Promise<T>): Promise<T> {
  const turn = (running.get(project) ?? Promise.resolve()).then(work)
  const settled = turn.catch(() => {}).then(() => { if (running.get(project) === settled) running.delete(project) })
  running.set(project, settled)
  return turn
}

/** Change issues of one project, one group after another. Never rejects: every issue gets a result. */
export function runChange(client: QueryClient, { project, issues, change, signal, onProgress }: ChangeRequest): Promise<ChangeRun> {
  return inTurn(project.path, async () => {
    const results: IssueResult[] = []
    for (let start = 0; start < issues.length; start += CHUNK) {
      const group = issues.slice(start, start + CHUNK)
      if (signal?.aborted) {
        results.push(...group.map(issue => ({ issue, outcome: { kind: 'not_started' as const } })))
        continue
      }
      results.push(...await changeGroup(project.path, group, change))
      onProgress?.(results.length)
    }
    await refresh(client, project.path, change, results.flatMap(({ outcome }) =>
      outcome.kind === 'changed' ? [outcome.after] : outcome.kind === 'conflict' && outcome.now ? [outcome.now] : []))

    // The browser supports a checked edit, but has no undo command.
    if (isWebCompanionBrowser()) return { results, entry: null }
    const steps = results.flatMap(({ issue, outcome }) =>
      outcome.kind === 'changed' && noUndoReason([issue], change) === null ? [{ before: outcome.before, after: outcome.after }] : [])
    return { results, entry: steps.length > 0 ? useChangeHistory.getState().add<IssueEntry>({ kind: 'issues', project, change, steps }) : null }
  })
}

/**
 * Show what bd reported at once, then load everything again. Without the first step a second
 * change made right away would be compared with the old values, and refused as outdated.
 */
async function refresh(client: QueryClient, project: string, change: IssueChange, states: readonly IssueState[]) {
  await showValues(client, project, states.map(state => valuesOf(state, change)))
  void invalidateProjectData(client, project)
  if (movesIssues(change)) void refreshMentioned(client, project)
}

/** An issue with those of the values that it has. A row of a list has fewer fields than an open issue. */
function patched<T extends Task | TaskDetail>(issue: T, { linked, ...values }: ShownValues): T {
  const known = Object.entries(values).filter(([key]) => key in issue)
  const next: T = { ...issue, ...Object.fromEntries(known) }
  if (!linked || !('links' in next)) return next
  const { link, isThere } = linked
  const others = next.links.filter(({ id, kind, outgoing }) => id !== link.id || kind !== link.kind || outgoing !== link.outgoing)
  return { ...next, links: isThere ? [...others, link] : others }
}

/** Put these values into the loaded list and the open issues. */
export async function showValues(client: QueryClient, project: string, states: readonly ShownValues[]) {
  if (states.length > 0) {
    const byId = new Map(states.map(state => [state.id, state]))
    const patch = <T extends Task | TaskDetail>(issue: T): T => {
      const state = byId.get(issue.id)
      return state ? patched(issue, state) : issue
    }
    // A load that is under way would bring the old values back.
    await client.cancelQueries({ predicate: ({ queryKey }) => queryKey[1] === project && (queryKey[0] === 'tasks' || queryKey[0] === 'task') })
    // With these values the list is of no revision that the backend knows, so the next refresh loads it.
    client.setQueryData<TasksResponse>(issueListKey(project), old => old && { ...old, revision: 0, tasks: old.tasks.map(patch) })
    for (const id of byId.keys()) client.setQueryData<TaskDetail>(['task', project, id], old => old && patch(old))
  }
}

async function changeGroup(project: string, group: readonly IssueInfo[], change: IssueChange): Promise<IssueResult[]> {
  const failed = (error: string): ChangeOutcome => ({ kind: 'failed', error, refusal: null })
  try {
    const answers = new Map((await unwrap(commands.changeIssues(project, group.map(issue => seenIssue(issue, change)), change))).map(({ id, outcome }) => [id, outcome]))
    return group.map(issue => ({ issue, outcome: answers.get(issue.id) ?? failed('No answer for this issue') }))
  } catch (error) {
    return group.map(issue => ({ issue, outcome: failed(errorMessage(error)) }))
  }
}

export interface UndoResult {
  undone: string[]
  /** Left alone, because somebody changed them in the meantime. */
  changedSince: string[]
  failed: Array<{ id: string; error: string }>
}

const undoing = new Set<number>()

function issueEntry(id: number): IssueEntry | undefined {
  const entry = useChangeHistory.getState().entries.find(candidate => candidate.id === id)
  return entry?.kind === 'issues' ? entry : undefined
}

/** Take a change back, newest issue first. An entry can only be used once at a time. */
export async function undoChange(client: QueryClient, { id: entryId }: IssueEntry): Promise<UndoResult> {
  const result: UndoResult = { undone: [], changedSince: [], failed: [] }
  // The entry as it is now: another undo may have used it, or moved its revisions on.
  const entry = issueEntry(entryId)
  if (!entry || undoing.has(entryId)) return result
  undoing.add(entryId)
  const { project, change } = entry
  const states: IssueState[] = []
  try {
    await inTurn(project.path, async () => {
      // Read when it is its turn: an undo that ran before may have moved the revisions on.
      const steps = issueEntry(entryId)?.steps ?? []
      for (const { before, after } of [...steps].reverse()) {
        try {
          const outcome = await unwrap(commands.undoIssueChange(project.path, change, before, after))
          if (outcome.kind === 'failed') result.failed.push({ id: after.id, error: outcome.error })
          else if (outcome.kind === 'changed_since') {
            result.changedSince.push(after.id)
            if (outcome.now) states.push(outcome.now)
          } else {
            states.push(outcome.now)
            result.undone.push(after.id)
            useChangeHistory.getState().moveOn(project.path, before, outcome.now)
          }
        } catch (error) {
          result.failed.push({ id: after.id, error: errorMessage(error) })
        }
      }
    })
  } finally {
    undoing.delete(entryId)
  }
  useChangeHistory.getState().settle(entryId, new Set([...result.undone, ...result.changedSince]))
  await refresh(client, project.path, change, states)
  return result
}
