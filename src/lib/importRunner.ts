import type { QueryClient } from '@tanstack/react-query'
import type { ImportChoices, ImportResult, ImportUndoOutcome } from '../bindings'
import { invalidateProjectData, refreshMentioned } from '../hooks/projectInvalidation'
import { commands, unwrap } from '../ipc'
import { useChangeHistory, type ImportEntry, type ProjectRef } from '../stores/changeHistory'
import { inTurn } from './changeRunner'

export interface ImportRun {
  result: ImportResult
  /** What can be taken back, if anything. */
  entry: ImportEntry | null
}

/** Import what was chosen for a change. Rejects when nothing was imported. */
export function runImport(client: QueryClient, project: ProjectRef, name: string, choices: ImportChoices): Promise<ImportRun> {
  return inTurn(project.path, async () => {
    const result = await unwrap(commands.runImport(project.path, name, choices))
    void refresh(client, project.path)
    const { undo } = result
    const isEmpty = !undo || undo.created.length + undo.renamed.length === 0
    return { result, entry: isEmpty ? null : useChangeHistory.getState().add<ImportEntry>({ kind: 'import', project, name, record: undo }) }
  })
}

const undoing = new Set<number>()

/** Take an import back. `null` when another undo is at it, or was. Rejects when nothing was undone and a new try can help. */
export async function undoImport(client: QueryClient, { id, project }: ImportEntry): Promise<ImportUndoOutcome | null> {
  if (undoing.has(id)) return null
  undoing.add(id)
  try {
    return await inTurn(project.path, async () => {
      // Read when it is its turn: an undo that ran before may have moved the revisions on.
      const entry = useChangeHistory.getState().entries.find(candidate => candidate.id === id)
      if (entry?.kind !== 'import') return null
      const outcome = await unwrap(commands.undoImport(project.path, entry.record))
      useChangeHistory.getState().drop(id)
      return outcome
    })
  } finally {
    undoing.delete(id)
    void refresh(client, project.path)
  }
}

/** Which issues are open is different now, and with that which of them commits mention. */
const refresh = (client: QueryClient, project: string) =>
  Promise.all([invalidateProjectData(client, project), refreshMentioned(client, project)])
