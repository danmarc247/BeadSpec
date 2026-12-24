import { useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { PlanningSave, SpecFile } from '../../../bindings'
import { invalidateSpecs } from '../../../hooks/useSpecReview'
import { unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { Button } from '../../ui/Button'
import { Notice } from '../parts'

export const FIELD = 'mt-1 block w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-2 text-sm font-normal text-(--color-fg) placeholder:text-(--color-fg-subtle)'

const OWN = ['openspec-home', 'planning-file', 'workflow-definitions', 'project-settings', 'change-details', 'spec-schemas', 'spec-validation', 'openspec-report', 'openspec-artifact']

/** Reloads what depends on the documents, the settings and the workflows of a project. */
export const invalidatePlanning = (client: QueryClient, project: string) => Promise.all([
  invalidateSpecs(client, project),
  client.invalidateQueries({ predicate: ({ queryKey: [family, owner] }) => owner === project && OWN.includes(String(family)) }),
])

type Answer = Promise<{ status: 'ok'; data: PlanningSave } | { status: 'error'; error: string }>
interface Problems { errors: string[]; warnings: string[] }

/** Saves a file or a form, and keeps what there is to say about it. */
export function usePlanningSave(project: string) {
  const client = useQueryClient()
  const [isSaving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [problems, setProblems] = useState<Problems | null>(null)
  const [hasConflict, setConflict] = useState(false)
  const reset = () => { setError(null); setProblems(null); setConflict(false) }
  /** The saved file, or `null` when nothing was written. */
  const save = async (send: () => Answer): Promise<SpecFile | null> => {
    reset()
    setSaving(true)
    try {
      const answer = await unwrap(send())
      if (answer.outcome === 'problems') setProblems(answer)
      else await invalidatePlanning(client, project)
      if (answer.outcome === 'conflict') setConflict(true)
      return answer.outcome === 'saved' ? answer.file : null
    } catch (reason) {
      setError(errorMessage(reason))
      return null
    } finally {
      setSaving(false)
    }
  }
  return { save, reset, isSaving, error, problems, hasConflict }
}

export function SaveProblems({ error, problems, isSaving, onAccept }: Pick<ReturnType<typeof usePlanningSave>, 'error' | 'problems' | 'isSaving'> & { onAccept: () => void }) {
  if (error) return <Notice tone="danger" role="alert">{error}</Notice>
  if (!problems) return null
  const { errors, warnings } = problems
  const list = (items: string[]) => <ul className="mt-1 list-disc space-y-1 pl-4 select-text [overflow-wrap:anywhere]">{items.map((item, i) => <li key={i} className="whitespace-pre-wrap">{item}</li>)}</ul>
  return (
    <div className="space-y-2">
      {errors.length > 0 && <Notice tone="danger" role="alert">Not saved. OpenSpec cannot use this version:{list(errors)}</Notice>}
      {warnings.length > 0 && (
        <Notice
          tone="warning" role="alert"
          action={errors.length === 0 && <Button size="xs" loading={isSaving} onClick={onAccept}>Save anyway</Button>}
        >
          {errors.length === 0 ? 'Not saved yet. Check this first:' : 'Also check:'}{list(warnings)}
        </Notice>
      )}
    </div>
  )
}
