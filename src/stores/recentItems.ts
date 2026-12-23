import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { draftStorage } from '../lib/draftStorage'

/** Something used in the command palette. Ids only: titles stay in the project. */
export type RecentItem = { kind: 'action'; id: string } | { kind: 'issue'; project: string; id: string }

const LIMIT = 30

export const useRecentItems = create<{ items: RecentItem[] }>()(persist(
  () => ({ items: [] as RecentItem[] }),
  { name: 'beadspec-palette-recent', storage: draftStorage() },
))

const same = (a: RecentItem, b: RecentItem) =>
  a.id === b.id && a.kind === b.kind && (a.kind === 'action' || (b.kind === 'issue' && a.project === b.project))

export function rememberItem(item: RecentItem) {
  useRecentItems.setState(({ items }) => ({ items: [item, ...items.filter(other => !same(other, item))].slice(0, LIMIT) }))
}
