import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { draftStorage } from '../lib/draftStorage'
import type { ForgottenIssue } from '../lib/openspec/cleanup'

type Stamps = Record<string, string>

interface StillNeeded {
  /** By project and issue: the stamp for which the user said that the issue is still needed. */
  projects: Record<string, Stamps>
  keep: (project: string, issues: readonly ForgottenIssue[]) => void
  /** Ask about this issue again. */
  askAgain: (project: string, id: string) => void
}

/** The answers "Still needed" of the clean-up. They stay on this computer. */
export const useStillNeeded = create<StillNeeded>()(persist(set => {
  const change = (project: string, next: (stamps: Stamps) => Stamps) =>
    set(({ projects }) => ({ projects: { ...projects, [project]: next(projects[project] ?? {}) } }))
  return {
    projects: {},
    keep: (project, issues) => change(project, stamps => ({ ...stamps, ...Object.fromEntries(issues.map(({ issue, stamp }) => [issue.id, stamp])) })),
    askAgain: (project, id) => change(project, ({ [id]: _gone, ...stamps }) => stamps),
  }
}, { name: 'beadspec-still-needed', storage: draftStorage(), partialize: ({ projects }) => ({ projects }) }))
