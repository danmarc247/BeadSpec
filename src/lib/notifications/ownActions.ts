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

  return {
    /** Runs a command that closes something. The new state can be on screen before it answers. */
    async during<R extends { status: string }>(project: string, kind: FinishedKind, id: string, command: () => Promise<R>): Promise<R> {
      const entry = key(project, kind, id)
      pending.delete(entry)
      pending.add(entry)
      if (pending.size > MAX_PENDING) pending.delete(pending.values().next().value!)
      try {
        const result = await command()
        if (result.status === 'error') pending.delete(entry)
        return result
      } catch (error) {
        pending.delete(entry)
        throw error
      }
    },
    has: (project: string, kind: FinishedKind, id: string) => pending.has(key(project, kind, id)),
    /** Whether this was an own action. The answer is yes only once. */
    take: (project: string, kind: FinishedKind, id: string) => pending.size > 0 && pending.delete(key(project, kind, id)),
    size: () => pending.size,
  }
}

export type OwnActions = ReturnType<typeof createOwnActions>

export const ownActions = createOwnActions()
