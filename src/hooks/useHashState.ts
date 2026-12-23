import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_FILTERS, decodeHash, encodeHash, type AppHashState } from '../lib/hashState'
import { activeTabForHash, useWorkspaceStore } from '../stores/workspace'

export type { AppHashState, OpenSpecState } from '../lib/hashState'

/** WebKit refuses more than 100 address changes in a few seconds, as when an arrow key is held. */
const FOLLOW_TAB_MS = 150

function replaceHash(state: AppHashState, taskId: string | null) {
  window.history.replaceState(null, '', '#' + encodeHash(state, taskId))
}

export function useHashState(): [AppHashState, (patch: Partial<AppHashState>) => void] {
  const [state, setState] = useState<AppHashState>(() => {
    const hash = window.location.hash
    if (!hash || hash === '#') return { filters: DEFAULT_FILTERS }
    return decodeHash(hash).state
  })

  // View state → URL. Each change is one step for the browser's back and forward.
  useEffect(() => {
    const taskId = activeTabForHash(useWorkspaceStore.getState())
    const current = decodeHash(window.location.hash)
    if (!window.location.hash) replaceHash(state, taskId)
    else if (encodeHash(current.state) !== encodeHash(state)) {
      window.history.pushState(null, '', '#' + encodeHash(state, taskId))
    } else if (current.taskId !== taskId) replaceHash(state, taskId)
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
    const handler = () => setState(decodeHash(window.location.hash).state)
    window.addEventListener('popstate', handler)
    return () => window.removeEventListener('popstate', handler)
  }, [])

  const setHashState = useCallback((patch: Partial<AppHashState>) => {
    setState(prev => ({ ...prev, ...patch }))
  }, [])

  return [state, setHashState]
}
