import { useEffect, useRef } from 'react'
import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'
import { DEFAULT_FILTERS, decodeHash, encodeHash, type AppHashState } from '../lib/hashState'
import { activeTabForHash, useWorkspaceStore } from '../stores/workspace'

export type { AppHashState, OpenSpecState } from '../lib/hashState'

/** WebKit refuses more than 100 address changes in a few seconds, as when an arrow key is held or typing fast. */
const FOLLOW_TAB_MS = 150
const SEARCH_HASH_MS = 250

function replaceHash(state: AppHashState, taskId: string | null) {
  window.history.replaceState(null, '', '#' + encodeHash(state, taskId))
}

function withoutSearch(state: AppHashState): AppHashState {
  if (!state.filters || !('search' in state.filters)) return state
  const { search: _omit, ...rest } = state.filters
  return { ...state, filters: rest }
}

export type HashStore = StoreApi<AppHashState>

function readHash(): AppHashState {
  const hash = window.location.hash
  if (!hash || hash === '#') return { filters: DEFAULT_FILTERS }
  return decodeHash(hash).state
}

export const createHashStore = (initial: AppHashState = readHash()): HashStore => createStore(() => initial)

/** Keeps the address and the view state in step. */
export function useHashSync(store: HashStore) {
  const state = useStore(store)
  const lastSearchReplaceAt = useRef(0)

  // View state → URL. Non-search navigation pushes a history entry; search-only edits
  // use throttled/debounced replaceState (never pushState) to prevent history spam and
  // stay well below WebKit's 100-calls/30s SecurityError threshold.
  useEffect(() => {
    const taskId = activeTabForHash(useWorkspaceStore.getState())
    const current = decodeHash(window.location.hash)
    if (!window.location.hash) {
      replaceHash(state, taskId)
      return
    }
    if (encodeHash(current.state) !== encodeHash(state)) {
      if (encodeHash(withoutSearch(current.state)) === encodeHash(withoutSearch(state))) {
        const elapsed = Date.now() - lastSearchReplaceAt.current
        if (elapsed >= SEARCH_HASH_MS) {
          lastSearchReplaceAt.current = Date.now()
          replaceHash(state, taskId)
          return
        }
        const timer = setTimeout(() => {
          lastSearchReplaceAt.current = Date.now()
          replaceHash(state, activeTabForHash(useWorkspaceStore.getState()))
        }, SEARCH_HASH_MS - elapsed)
        return () => clearTimeout(timer)
      }
      window.history.pushState(null, '', '#' + encodeHash(state, taskId))
    } else if (current.taskId !== taskId) {
      replaceHash(state, taskId)
    }
  }, [state])

  // Active tab → URL, one way and without adding history entries.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const follow = () => {
      timer = undefined
      const taskId = activeTabForHash(useWorkspaceStore.getState())
      const current = decodeHash(window.location.hash)
      if (current.taskId !== taskId) replaceHash(current.state, taskId)
    }
    const unsubscribe = useWorkspaceStore.subscribe(() => { timer ??= setTimeout(follow, FOLLOW_TAB_MS) })
    return () => { unsubscribe(); clearTimeout(timer) }
  }, [])

  // Browser back/forward
  useEffect(() => {
    const handler = () => store.setState(decodeHash(window.location.hash).state, true)
    window.addEventListener('popstate', handler)
    return () => window.removeEventListener('popstate', handler)
  }, [store])
}
