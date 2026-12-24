import { useId, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { PlanningSave, SpecFile } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { unwrap } from '../../../ipc'
import { Button } from '../../ui/Button'
import { Skeleton } from '../../ui/Skeleton'
import { Notice } from '../parts'
import { FileEditor } from './FileEditor'
import { FIELD, SaveProblems, usePlanningSave } from './saving'

type Answer<T> = Promise<{ status: 'ok'; data: T } | { status: 'error'; error: string }>
/** `SettingsFile` of the bindings, for any form. */
interface Settings<T> { path: string; file: SpecFile | null; form: T | null; problem: string | null; other: string[] }

/** Reads a settings file as a form, and saves what was changed. */
export function useSettingsForm<T extends object>({ project, queryKey, read, write }: {
  project: string
  queryKey: readonly [family: string, project: string, ...string[]]
  read: () => Answer<Settings<T>>
  write: (form: T, hash: string | null, acceptWarnings: boolean) => Answer<PlanningSave>
}) {
  const query = useQuery({ queryKey, queryFn: () => unwrap(read()), retry: false, gcTime: 0, refetchOnWindowFocus: false })
  const saving = usePlanningSave(project)
  const [draft, setDraft] = useState<T | null>(null)
  const [savedText, setSavedText] = useState<string | null>(null)
  const form = draft ?? query.data?.form ?? null
  const isChanged = draft !== null && JSON.stringify(draft) !== JSON.stringify(query.data?.form)
  return {
    ...saving, query, form, isChanged,
    /** The file is on disk as the form shows it. */
    isSaved: !isChanged && savedText !== null,
    change: (part: Partial<T>) => {
      if (!form) return
      saving.reset()
      setSavedText(null)
      setDraft({ ...form, ...part })
    },
    discard: () => { saving.reset(); setDraft(null) },
    submit: async (acceptWarnings = false) => {
      if (!draft) return false
      const file = await saving.save(() => write(draft, query.data?.file?.hash ?? null, acceptWarnings))
      if (!file) return false
      setDraft(null)
      setSavedText(file.text)
      return true
    },
  }
}

type FormState<T extends object> = ReturnType<typeof useSettingsForm<T>>

/** The fields with everything around them: loading, files that need the text editor, and problems with saving. */
export function SettingsForm<T extends object>({ project, state, title, children }: { project: string; state: FormState<T>; title: string; children: (form: T) => ReactNode }) {
  const [isText, setText] = useState(false)
  const { query, form } = state
  if (query.isPending) return <Skeleton className="h-40 w-full" />
  if (query.error) return <Notice tone="danger" role="alert" action={<Button size="xs" onClick={() => void query.refetch()}>Try again</Button>}>{String(query.error)}</Notice>
  const { path, file, problem, other } = query.data
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 text-xs [overflow-wrap:anywhere]">{path}</code>
        <Button size="xs" disabled={state.isChanged || state.isSaving} onClick={() => setText(true)}>Edit as text</Button>
      </div>
      {problem && <Notice tone="warning">The form cannot show this file. {problem} Edit it as text.</Notice>}
      {form && children(form)}
      {form && other.length > 0 && <p className="text-xs">Also in this file: {other.join(', ')}. The form leaves these settings as they are.</p>}
      {state.hasConflict && (
        <Notice tone="warning" role="alert" action={<Button size="xs" onClick={state.discard}>Load the file</Button>}>
          The file was changed in the meantime, so nothing was saved. Save again to use the values of this form.
        </Notice>
      )}
      <SaveProblems {...state} onAccept={() => void state.submit(true)} />
      {state.isSaved && <Notice tone="success" role="status">Saved.</Notice>}
      {isText && <FileEditor project={project} path={path} title={title} initial={file ? '' : 'schema: spec-driven\n'} onClose={() => setText(false)} />}
    </div>
  )
}

/** A list of texts, one field each. A text can have several lines. */
export function TextList({ label, item, values, onChange }: { label: string; item: string; values: string[]; onChange: (values: string[]) => void }) {
  const id = useId()
  return (
    <fieldset className="min-w-0">
      <legend className="font-medium text-(--color-fg)">{label}</legend>
      {values.map((value, at) => (
        <div key={at} className="mt-1 flex items-start gap-2">
          <textarea
            id={`${id}-${at}`} aria-label={`${label}: ${item} ${at + 1}`} rows={Math.min(6, value.split('\n').length)} value={value} className={cn(FIELD, 'mt-0 resize-y')}
            onChange={event => onChange(values.map((other, i) => (i === at ? event.target.value : other)))}
          />
          <Button variant="ghost" size="sm" aria-label={`Remove ${item} ${at + 1} of ${label}`} onClick={() => onChange(values.filter((_, i) => i !== at))}>Remove</Button>
        </div>
      ))}
      <Button size="xs" className="mt-1" aria-label={`Add ${item} to ${label}`} onClick={() => onChange([...values, ''])}>Add {item}</Button>
    </fieldset>
  )
}
