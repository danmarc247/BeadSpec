import { create } from 'zustand'
import type { IssueChange, IssueState } from '../bindings'

export interface ProjectRef {
  path: string
  name: string
}

export interface ChangeStep {
  before: IssueState
  after: IssueState
}

/** One change that can be taken back. It belongs to the project it was made in. */
export interface ChangeEntry {
  id: number
  project: ProjectRef
  change: IssueChange
  steps: ChangeStep[]
}

const LIMIT = 50

interface ChangeHistoryState {
  /** Oldest first. Kept until the app closes, and never written to disk. */
  entries: ChangeEntry[]
  add: (entry: Omit<ChangeEntry, 'id'>) => ChangeEntry
  /** Take these issues out of an entry, and the entry out of the list when none is left. */
  settle: (entryId: number, issueIds: ReadonlySet<string>) => void
  /** An undo is a new write, so what an older entry has to find is what the undo left behind. */
  moveOn: (project: string, undone: IssueState, now: IssueState) => void
}

let nextId = 1

export const useChangeHistory = create<ChangeHistoryState>(set => ({
  entries: [],
  add: entry => {
    const added = { ...entry, id: nextId++ }
    set(({ entries }) => ({ entries: [...entries, added].slice(-LIMIT) }))
    return added
  },
  settle: (entryId, issueIds) => set(({ entries }) => ({
    entries: entries.flatMap(entry => {
      if (entry.id !== entryId) return [entry]
      const steps = entry.steps.filter(step => !issueIds.has(step.after.id))
      return steps.length > 0 ? [{ ...entry, steps }] : []
    }),
  })),
  moveOn: (project, undone, now) => set(({ entries }) => ({
    entries: entries.map(entry => entry.project.path !== project ? entry : {
      ...entry,
      steps: entry.steps.map(step => step.after.id === undone.id && step.after.revision === undone.revision
        ? { ...step, after: { ...step.after, revision: now.revision } }
        : step),
    }),
  })),
}))
