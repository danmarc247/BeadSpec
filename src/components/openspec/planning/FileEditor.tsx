import { useId, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { SpecFile } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { cn } from '../../../lib/cn'
import { draftId, useSpecDrafts } from '../../../stores/specDrafts'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Skeleton } from '../../ui/Skeleton'
import { Notice } from '../parts'
import { StoreLine } from '../PlanningStore'
import { FIELD, SaveProblems, usePlanningSave } from './saving'

interface FileEditorProps {
  project: string
  /** From the project folder. */
  path: string
  title: string
  about?: ReactNode
  /** The text of a file that does not exist yet. */
  initial?: string
  onClose: () => void
}

/** Edits a whole file. Text that is not saved stays for the next time. */
export function FileEditor({ project, path, title, about, initial = '', onClose }: FileEditorProps) {
  const field = useId()
  const id = draftId(project, '', path, { kind: 'edit' })
  const draft = useSpecDrafts(state => state.drafts[id])
  const setDraft = useSpecDrafts(state => state.setDraft)
  const removeDraft = useSpecDrafts(state => state.removeDraft)
  const file = useQuery<SpecFile | null>({
    queryKey: ['planning-file', project, path], queryFn: () => unwrap(commands.readPlanningFile(project, path)),
    retry: false, gcTime: 0, refetchOnWindowFocus: false,
  })
  const saving = usePlanningSave(project)

  const onDisk = file.data?.text ?? ''
  const text = draft?.text ?? (file.data ? onDisk : initial)
  const base = draft?.base ?? onDisk
  const isChanged = file.data ? text !== onDisk : true
  const changedMeanwhile = !!draft && base !== onDisk
  const canSave = file.isSuccess && isChanged && !changedMeanwhile && text.trim() !== '' && !saving.isSaving
  const save = async (acceptWarnings = false) => {
    if (!canSave) return
    const saved = await saving.save(() => commands.savePlanningFile(project, path, text, file.data?.hash ?? null, acceptWarnings))
    if (!saved) return
    removeDraft(id)
    onClose()
  }

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !saving.isSaving) onClose() }}>
      <Dialog.Content size="wide">
        <Dialog.Header>{title}</Dialog.Header>
        <Dialog.Body className="space-y-3">
          <StoreLine project={project} />
          {about}
          {file.isPending && <Skeleton className="h-60 w-full" />}
          {file.error && <Notice tone="danger" role="alert" action={<Button size="xs" onClick={() => void file.refetch()}>Try again</Button>}>{String(file.error)}</Notice>}
          {file.isSuccess && (
            <>
              <label htmlFor={field} className="block font-mono text-xs [overflow-wrap:anywhere]">{path}</label>
              <textarea
                id={field} rows={Math.min(26, Math.max(12, text.split('\n').length + 1))} spellCheck={false} value={text}
                className={cn(FIELD, 'mt-0 resize-y font-mono text-xs leading-5')}
                onChange={event => { saving.reset(); setDraft(id, { text: event.target.value, base }) }}
                onKeyDown={event => {
                  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
                  event.preventDefault()
                  void save()
                }}
              />
            </>
          )}
          {changedMeanwhile && (
            <Notice tone="warning" role="alert">
              {file.data ? 'The file was changed after you started. Saving would undo that change.' : 'The file was deleted after you started. Saving would create it again.'}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="xs" onClick={() => removeDraft(id)}>{file.data ? 'Load the file' : 'Discard my text'}</Button>
                <Button size="xs" variant="ghost" onClick={() => setDraft(id, { text, base: onDisk })}>Keep my text</Button>
              </div>
            </Notice>
          )}
          <SaveProblems {...saving} onAccept={() => void save(true)} />
        </Dialog.Body>
        <Dialog.Footer>
          {draft && !changedMeanwhile && text !== (file.data ? onDisk : initial) && <Button variant="ghost" className="mr-auto" disabled={saving.isSaving} onClick={() => { saving.reset(); removeDraft(id) }}>Discard changes</Button>}
          <Button disabled={saving.isSaving} onClick={onClose}>Close</Button>
          <Button variant="primary" loading={saving.isSaving} disabled={!canSave} onClick={() => void save()}>{file.data === null ? 'Create file' : 'Save'}</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
