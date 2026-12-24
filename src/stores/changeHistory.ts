import { create } from 'zustand'
import type { ImportRecord, IssueChange, IssueState } from '../bindings'

export interface ProjectRef {
  path: string
  name: string
}

export interface ChangeStep {
  before: IssueState
  after: IssueState
}

interface Entry {
  id: number
  project: ProjectRef
}

/** One change to one or more issues. */
export interface IssueEntry extends Entry {
  kind: 'issues'
  change: IssueChange
  steps: ChangeStep[]
}

/** The import of an OpenSpec change. It is taken back as a whole or not at all. */
export interface ImportEntry extends Entry {
  kind: 'import'
  name: string
  record: ImportRecord
}

/** Something that can be taken back. It belongs to the project it was made in. */
export type ChangeEntry = IssueEntry | ImportEntry

const LIMIT = 50

interface ChangeHistoryState {
  /** Oldest first. Kept until the app closes, and never written to disk. */
  entries: ChangeEntry[]
  add: <E extends ChangeEntry>(entry: Omit<E, 'id'>) => E
  drop: (entryId: number) => void
  /** Take these issues out of an entry, and the entry out of the list when none is left. */
  settle: (entryId: number, issueIds: ReadonlySet<string>) => void
  /** An undo is a new write, so what an older entry has to find is what the undo left behind. */
  moveOn: (project: string, undone: IssueState, now: IssueState) => void
}

let nextId = 1

export const useChangeHistory = create<ChangeHistoryState>(set => ({
  entries: [],
  add: <E extends ChangeEntry>(entry: Omit<E, 'id'>) => {
    const added = { ...entry, id: nextId++ } as E
    set(({ entries }) => ({ entries: [...entries, added].slice(-LIMIT) }))
    return added
  },
  drop: entryId => set(({ entries }) => ({ entries: entries.filter(entry => entry.id !== entryId) })),
  settle: (entryId, issueIds) => set(({ entries }) => ({
    entries: entries.flatMap(entry => {
      if (entry.id !== entryId || entry.kind !== 'issues') return [entry]
      const steps = entry.steps.filter(step => !issueIds.has(step.after.id))
      return steps.length > 0 ? [{ ...entry, steps }] : []
    }),
  })),
  moveOn: (project, undone, now) => set(({ entries }) => {
    const isUndone = ({ id, revision }: { id: string; revision: string | null }) => id === undone.id && revision === undone.revision
    const moved = <M extends { id: string; revision: string | null }>(mark: M): M => (isUndone(mark) ? { ...mark, revision: now.revision } : mark)
    return {
      entries: entries.map(entry => {
        if (entry.project.path !== project) return entry
        if (entry.kind === 'issues') return { ...entry, steps: entry.steps.map(step => ({ ...step, after: moved(step.after) })) }
        const { created, renamed } = entry.record
        return { ...entry, record: { created: created.map(moved), renamed: renamed.map(issue => ({ ...issue, after: moved(issue.after) })) } }
      }),
    }
  }),
}))
