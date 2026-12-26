import { useEffect, useRef } from 'react'
import { useStore } from 'zustand'
import { createStore, type StoreApi } from 'zustand/vanilla'
import { DEFAULT_FILTERS, decodeHash, encodeHash, type AppHashState } from '../lib/hashState'
import { isWebCompanionBrowser } from '../lib/ipcTransport'
import { activeTabForHash, areTabsAlone, useWorkspaceStore } from '../stores/workspace'
import { seedFromHash } from '../stores/workspacePersist'
import { useProjectStore } from './useProject'

export type { AppHashState, OpenSpecState } from '../lib/hashState'

/** WebKit refuses more than 100 address changes in a few seconds, as when an arrow key is held or typing fast. */
const FOLLOW_TAB_MS = 150
const SEARCH_HASH_MS = 250

function visibleTab() {
  const workspace = useWorkspaceStore.getState()
  if (isWebCompanionBrowser() && workspace.isNarrow && !areTabsAlone(workspace)) return null
  return activeTabForHash(workspace)
}

// Keep the project identity out of the URL. A history entry must never select
// an issue with the same id in a different project.
function detailState(taskId: string | null) {
  const project = useProjectStore.getState().activeProjectId
  return taskId && project && isWebCompanionBrowser() && useWorkspaceStore.getState().isNarrow
    ? { detailProject: project } : null
}

function replaceHash(state: AppHashState, taskId: string | null) {
  window.history.replaceState(detailState(taskId), '', '#' + encodeHash(state, taskId))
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
    const taskId = visibleTab()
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
          replaceHash(state, visibleTab())
        }, SEARCH_HASH_MS - elapsed)
        return () => clearTimeout(timer)
      }
      window.history.pushState(detailState(taskId), '', '#' + encodeHash(state, taskId))
    } else if (current.taskId !== taskId) {
      replaceHash(state, taskId)
    }
  }, [state])

  // On phones the detail takes the place of the list. Give that transition
  // one history entry, then keep following the active tab within it.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const follow = () => {
      timer = undefined
      const taskId = visibleTab()
      const current = decodeHash(window.location.hash)
      if (current.taskId !== taskId) replaceHash(current.state, taskId)
    }
    const unsubscribe = useWorkspaceStore.subscribe((next, prev) => {
      if (next.isNarrow && prev.isNarrow && next.side !== prev.side && isWebCompanionBrowser()) {
        const { state, taskId } = decodeHash(window.location.hash)
        const id = visibleTab()
        const entry = detailState(id)
        if (!taskId && entry && encodeHash(store.getState()) === encodeHash(state)) {
          window.history.pushState(entry, '', '#' + encodeHash(state, id))
          return
        }
        if (!id && taskId) replaceHash(state, null)
      }
      timer ??= setTimeout(follow, FOLLOW_TAB_MS)
    })
    return () => { unsubscribe(); clearTimeout(timer) }
  }, [store])

  // Browser back/forward
  useEffect(() => {
    const handler = (event: PopStateEvent) => {
      const { state, taskId } = decodeHash(window.location.hash)
      store.setState(state, true)
      const workspace = useWorkspaceStore.getState()
      if (!workspace.isNarrow || !isWebCompanionBrowser()) return
      const project = useProjectStore.getState().activeProjectId
      if (taskId && project && event.state?.detailProject === project) seedFromHash(taskId)
      else workspace.showList()
    }
    window.addEventListener('popstate', handler)
    return () => window.removeEventListener('popstate', handler)
  }, [store])
}
