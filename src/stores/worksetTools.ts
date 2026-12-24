import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface WorksetTools {
  /** The program that opened a workset last, by project and workset. */
  used: Record<string, string>
  /** The program that was used last for any workset. */
  last: string | null
  remember: (project: string, workset: string, tool: string) => void
}

const keyOf = (project: string, workset: string) => `${project}\n${workset}`

/** Which program a person opens worksets with. OpenSpec can save one only when it creates a workset. */
export const useWorksetTools = create<WorksetTools>()(persist(set => ({
  used: {},
  last: null,
  remember: (project, workset, tool) => set(({ used }) => ({ used: { ...used, [keyOf(project, workset)]: tool }, last: tool })),
}), { name: 'beadspec-workset-tools' }))

/** The program to offer first: the last one for this workset, then its saved one, then the last one for any. */
export const preferredTool = ({ used, last }: Pick<WorksetTools, 'used' | 'last'>, project: string, workset: string, saved: string | null) =>
  used[keyOf(project, workset)] ?? saved ?? last
