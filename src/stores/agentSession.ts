import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { draftStorage } from '../lib/draftStorage'

export interface OwnNote { id: string; title: string; body: string | null }

/** What the user wrote and chose in Explore, Draft and Build of one change. */
export interface SessionMemory {
  notes: readonly OwnNote[]
  /** Keys of the decisions that the user confirmed. */
  confirmed: readonly string[]
  /** Files of a draft that the user ticked or unticked, by run and path. */
  ticks: Readonly<Record<string, boolean>>
}

const NOTHING: SessionMemory = { notes: [], confirmed: [], ticks: {} }

const keyOf = (project: string, change: string) => JSON.stringify([project, change])

/** Outlives the page, which is removed when another part of the change is opened. */
const useAgentSessionStore = create<{ sessions: Record<string, SessionMemory> }>()(persist(() => ({ sessions: {} }), {
  name: 'beadspec-agent-sessions',
  storage: draftStorage(),
}))

export const useSessionMemory = (project: string, change: string): SessionMemory =>
  useAgentSessionStore(state => state.sessions[keyOf(project, change)] ?? NOTHING)

export function updateSessionMemory(project: string, change: string, update: (memory: SessionMemory) => Partial<SessionMemory>) {
  const key = keyOf(project, change)
  useAgentSessionStore.setState(({ sessions }) => {
    const memory = sessions[key] ?? NOTHING
    return { sessions: { ...sessions, [key]: { ...memory, ...update(memory) } } }
  })
}
