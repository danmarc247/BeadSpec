import { create } from 'zustand'
import type { LinkedCommit, PullRequest, TraceSubject } from '../../bindings'

export type DiffTarget = { kind: 'commit'; commit: LinkedCommit } | { kind: 'pull'; pull: PullRequest }

export interface OpenDiff {
  target: DiffTarget
  /** Path of the selected file; the first one when missing. */
  path?: string
}

interface OpenDiffStore {
  open: Record<string, OpenDiff | undefined>
  set: (key: string, diff: OpenDiff | undefined) => void
}

/** Which diff is open per issue or change, so that going to Impact and back returns to it. */
export const useOpenDiffs = create<OpenDiffStore>(set => ({
  open: {},
  set: (key, diff) => set(state => {
    const { [key]: _closed, ...open } = state.open
    return { open: diff ? { ...open, [key]: diff } : open }
  }),
}))

export const subjectKey = (project: string, subject: TraceSubject) =>
  JSON.stringify([project, subject.kind, subject.kind === 'issue' ? subject.id : subject.name])

/** The `data-change` of the row that opens this diff. */
export const rowId = (target: DiffTarget) =>
  target.kind === 'commit' ? `commit-${target.commit.hash}` : `pull-${target.pull.number}`
