/** Changes are collected until none came for this long. */
const QUIET_MS = 250
/** Under steady changes the lists are loaded at least this often. */
const MAX_WAIT_MS = 1_000
/** A round that hangs holds back the next one only this long. */
const MAX_ROUND_MS = 30_000

export interface Changes {
  ids: Set<string>
  /** Something changed that no id was given for. */
  everything: boolean
}

/**
 * Turns single changes into rounds of loading. Rounds never overlap: what comes in during one is
 * loaded right after it. While the window is hidden, changes are only remembered.
 */
export function collectChanges(load: (changes: Changes) => Promise<unknown>) {
  let waiting: Changes | null = null
  let since = 0
  let isLoading = false
  let isStopped = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const start = async () => {
    clearTimeout(timer)
    if (!waiting || isLoading || isStopped || document.visibilityState === 'hidden') return
    const changes = waiting
    waiting = null
    isLoading = true
    let limit: ReturnType<typeof setTimeout> | undefined
    await Promise.race([load(changes), new Promise(resolve => { limit = setTimeout(resolve, MAX_ROUND_MS) })])
    clearTimeout(limit)
    isLoading = false
    schedule()
  }
  const schedule = () => {
    clearTimeout(timer)
    if (!waiting || isLoading || isStopped) return
    timer = setTimeout(() => void start(), Math.max(0, Math.min(QUIET_MS, since + MAX_WAIT_MS - Date.now())))
  }
  const onVisibility = () => void start()
  document.addEventListener('visibilitychange', onVisibility)

  return {
    /** No ids means that anything may have changed. */
    add(ids: readonly string[]) {
      if (!waiting) {
        waiting = { ids: new Set(), everything: false }
        since = Date.now()
      }
      for (const id of ids) waiting.ids.add(id)
      if (ids.length === 0) waiting.everything = true
      schedule()
    },
    /** Ends the collection. Returns the changes that were not loaded. */
    stop(): Changes | null {
      isStopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      return waiting
    },
  }
}
