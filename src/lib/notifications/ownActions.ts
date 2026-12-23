export type FinishedKind = 'issue' | 'plan'

/** Enough for the largest bulk action; the oldest entries go first. */
const MAX_PENDING = 1_000

/**
 * What the person closed in this window, so it is not reported back as news.
 * An entry stays until a snapshot shows the result, and goes away when the command fails.
 */
export function createOwnActions() {
  const pending = new Set<string>()
  const key = (project: string, kind: FinishedKind, id: string) => JSON.stringify([project, kind, id])

  /**
   * Runs a command that closes some of these. The new state can be on screen before it
   * answers. `closedIn` reads from the answer which ones it closed; the others are forgotten.
   */
  async function duringAll<R>(project: string, kind: FinishedKind, ids: readonly string[], command: () => Promise<R>, closedIn: (result: R) => readonly string[]): Promise<R> {
    const forget = (id: string) => pending.delete(key(project, kind, id))
    for (const id of ids) {
      forget(id)
      pending.add(key(project, kind, id))
      if (pending.size > MAX_PENDING) pending.delete(pending.values().next().value!)
    }
    try {
      const result = await command()
      const closed = new Set(closedIn(result))
      for (const id of ids) if (!closed.has(id)) forget(id)
      return result
    } catch (error) {
      ids.forEach(forget)
      throw error
    }
  }

  return {
    duringAll,
    /** The same for a command that closes one thing or fails. */
    during: <R extends { status: string }>(project: string, kind: FinishedKind, id: string, command: () => Promise<R>): Promise<R> =>
      duringAll(project, kind, [id], command, result => (result.status === 'error' ? [] : [id])),
    has: (project: string, kind: FinishedKind, id: string) => pending.has(key(project, kind, id)),
    /** Whether this was an own action. The answer is yes only once. */
    take: (project: string, kind: FinishedKind, id: string) => pending.size > 0 && pending.delete(key(project, kind, id)),
    size: () => pending.size,
  }
}

export type OwnActions = ReturnType<typeof createOwnActions>

export const ownActions = createOwnActions()
