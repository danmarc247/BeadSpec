/** Previews and archives several changes, one after another. */
import type { ArchivePreview } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../errorMessage'
import { describeRefusal } from './archiveRefusal'
import { summariseMerge } from './specMerge'

export interface ChangePreview {
  name: string
  preview: ArchivePreview | null
  /** Why it cannot be archived. */
  problem: string | null
}

export type ArchiveOutcome =
  | { kind: 'archived'; as: string }
  | { kind: 'failed'; error: string }
  | { kind: 'not_started' }

export interface ArchiveResult { name: string; outcome: ArchiveOutcome }

interface RunOptions {
  /** Stops before the next change. The one under way finishes. */
  signal?: AbortSignal
  onProgress?: (done: number) => void
}

const problemOf = (preview: ArchivePreview): string | null =>
  preview.refusal ? describeRefusal(preview.refusal) : (preview.unfinished_tasks ? 'It has unfinished tasks now.' : null)

/** Tries each change on a copy of the specs. Never rejects. */
export async function previewChanges(project: string, names: readonly string[], { signal, onProgress }: RunOptions = {}): Promise<ChangePreview[]> {
  const previews: ChangePreview[] = []
  for (const name of names) {
    if (signal?.aborted) break
    try {
      const preview = await unwrap(commands.previewArchive(project, name))
      previews.push({ name, preview, problem: problemOf(preview) })
    } catch (error) {
      previews.push({ name, preview: null, problem: errorMessage(error) })
    }
    onProgress?.(previews.length)
  }
  return previews
}

/** What archiving does to the requirements. The texts around them differ once another change was archived. */
const effect = (preview: ArchivePreview) => JSON.stringify(preview.merges.map(summariseMerge)
  .map(({ id, isRemoved, requirements }) => [id, isRemoved, requirements.map(({ name, operation }) => `${operation} ${name}`).sort()])
  .sort())

async function archiveOne(project: string, { name, preview: seen }: ChangePreview): Promise<ArchiveOutcome> {
  try {
    // The changes archived before this one moved the specs on, so the preview that was shown is out of date.
    const now = await unwrap(commands.previewArchive(project, name))
    const problem = problemOf(now)
    if (problem) return { kind: 'failed', error: problem }
    if (!seen || effect(now) !== effect(seen)) {
      return { kind: 'failed', error: 'Archiving it would now change other requirements than the preview showed. It was left as it is.' }
    }
    return { kind: 'archived', as: await unwrap(commands.archiveChange(project, name, now.fingerprint, false)) }
  } catch (error) {
    return { kind: 'failed', error: errorMessage(error) }
  }
}

/** Archives the changes in this order. One that fails does not stop the others. Never rejects. */
export async function archiveChanges(project: string, changes: readonly ChangePreview[], { signal, onProgress }: RunOptions = {}): Promise<ArchiveResult[]> {
  const results: ArchiveResult[] = []
  for (const change of changes) {
    results.push({ name: change.name, outcome: signal?.aborted ? { kind: 'not_started' } : await archiveOne(project, change) })
    if (!signal?.aborted) onProgress?.(results.length)
  }
  return results
}

const WORDS = { added: 'new', modified: 'changed', removed: 'removed', renamed: 'renamed' } as const

/** "Requirements in 2 specs: 2 new, 1 changed.", or that no spec changes. */
export function describeEffect({ merges }: ArchivePreview): string {
  const operations = merges.map(summariseMerge).flatMap(({ requirements }) => requirements.map(({ operation }) => operation))
  if (merges.length === 0) return 'Changes no main spec.'
  const parts = (Object.keys(WORDS) as Array<keyof typeof WORDS>).flatMap(operation => {
    const count = operations.filter(other => other === operation).length
    return count > 0 ? [`${count} ${WORDS[operation]}`] : []
  })
  const specs = `${merges.length} ${merges.length === 1 ? 'spec' : 'specs'}`
  if (parts.length === 0) return `Changes the text of ${specs}.`
  return `Requirements in ${specs}: ${parts.join(', ')}.`
}
