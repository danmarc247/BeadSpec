import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { draftStorage } from '../lib/draftStorage'
import type { NeedItem } from '../lib/needs-you/items'

type Stamps = Record<string, string>

interface ProjectMemory {
  /** What was on screen the last time somebody looked. */
  seen: Stamps
  /** Hidden by the user until there is something new under the same key. */
  hidden: Stamps
}

interface NeedsYouMemory {
  projects: Record<string, ProjectMemory>
  markSeen: (project: string, items: readonly NeedItem[]) => void
  hide: (project: string, item: NeedItem) => void
  unhide: (project: string, key: string) => void
  /** Forgets what is gone. Only call it when every source has answered. */
  prune: (project: string, items: readonly NeedItem[]) => void
}

const NOTHING: ProjectMemory = { seen: {}, hidden: {} }
const stampsOf = (items: readonly NeedItem[]): Stamps => Object.fromEntries(items.map(item => [item.key, item.stamp]))

/** What you have already looked at in "Needs you". It stays on this computer. */
export const useNeedsYouMemory = create<NeedsYouMemory>()(persist(set => {
  const change = (project: string, next: (memory: ProjectMemory) => ProjectMemory) =>
    set(({ projects }) => ({ projects: { ...projects, [project]: next(projects[project] ?? NOTHING) } }))
  return {
    projects: {},
    markSeen: (project, items) => change(project, memory => ({ ...memory, seen: { ...memory.seen, ...stampsOf(items) } })),
    hide: (project, item) => change(project, memory => ({ ...memory, hidden: { ...memory.hidden, [item.key]: item.stamp } })),
    unhide: (project, key) => change(project, ({ hidden: { [key]: _shown, ...hidden }, ...memory }) => ({ ...memory, hidden })),
    prune: (project, items) => change(project, memory => {
      const present = new Set(items.map(item => item.key))
      const keep = (stamps: Stamps) => Object.fromEntries(Object.entries(stamps).filter(([key]) => present.has(key)))
      return { seen: keep(memory.seen), hidden: keep(memory.hidden) }
    }),
  }
}, { name: 'beadspec-needs-you', storage: draftStorage(), partialize: ({ projects }) => ({ projects }) }))

/** Nothing is new on the very first look: a mark on every row would say nothing. */
export function isNew(memory: ProjectMemory | undefined, item: NeedItem): boolean {
  return memory !== undefined && memory.seen[item.key] !== item.stamp
}

export function isHidden(memory: ProjectMemory | undefined, item: NeedItem): boolean {
  return memory?.hidden[item.key] === item.stamp
}
