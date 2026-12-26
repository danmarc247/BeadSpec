import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ArchivePreview } from '../../bindings'
import { invalidateSpecs } from '../../hooks/useSpecReview'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import type { ReviewProgress } from '../../lib/openspec/review'
import { summariseMerge, type MergeSummary } from '../../lib/openspec/specMerge'
import { openChangePrompt } from '../../stores/changePrompt'
import { useGitViews } from '../../stores/moduleSettings'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Skeleton } from '../ui/Skeleton'
import { useToast } from '../../stores/toasts'
import { ArchiveRefusal } from './ArchiveRefusal'
import { SkippedActions } from './LifecycleActions'
import { Chip, Notice, OperationChip } from './parts'
import { StoreLine } from './PlanningStore'
import { Lines, RequirementText } from './SpecText'

interface ArchiveDialogProps {
  project: string
  change: string
  progress: ReviewProgress
  onClose: () => void
  /** Opens the part of the change where something is left to do. */
  onShow: (part: 'overview' | 'requirements' | 'tasks') => void
  /** Called with the folder name the change has now. */
  onArchived: (name: string) => void
}

export function ArchiveDialog({ project, change, progress, onClose, onShow, onArchived }: ArchiveDialogProps) {
  const gitViews = useGitViews()
  const client = useQueryClient()
  const { toast } = useToast()
  const [allowUnfinished, setAllowUnfinished] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { data: preview, error: previewError, isFetching, refetch } = useQuery({
    queryKey: ['archive-preview', project, change],
    queryFn: () => unwrap(commands.previewArchive(project, change)),
    // The preview must show the files as they are now.
    staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  })

  const archive = async ({ fingerprint }: ArchivePreview) => {
    setArchiving(true)
    setError(null)
    try {
      const archived = await unwrap(commands.archiveChange(project, change, fingerprint, allowUnfinished))
      toast(`Archived as ${archived}`)
      await invalidateSpecs(client, project)
      onArchived(archived)
    } catch (reason) {
      setError(errorMessage(reason, 'Could not archive change.'))
      setArchiving(false)
      void refetch()
    }
  }

  const ready = preview && !isFetching && !preview.refusal
  const unaccepted = progress.total - progress.accepted
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !archiving) onClose() }}>
      <Dialog.Content data-tour={ready ? 'openspec-archive-preview' : undefined} className="flex max-h-[85vh] max-w-3xl flex-col">
        <Dialog.Header>Archive “{change}”</Dialog.Header>
        <Dialog.Body className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          <StoreLine project={project} />
          {error && <Notice tone="danger" role="alert">{error}</Notice>}
          {previewError && !isFetching && (
            <Notice tone="danger" role="alert" action={<Button size="xs" onClick={() => void refetch()}>Try again</Button>}>{String(previewError)}</Notice>
          )}
          {isFetching && (
            <div role="status" className="space-y-3">
              <p>Trying it on a copy of your specs…</p>
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          )}
          {preview?.refusal && !isFetching && (
            <ArchiveRefusal
              project={project} change={change} refusal={preview.refusal} onShow={onShow} onClose={onClose}
              onArchived={name => { void invalidateSpecs(client, project); onArchived(name) }}
            />
          )}
          {ready && (
            <>
              <p>
                The change moves to <span className="break-all font-mono text-xs text-(--color-fg)">openspec/changes/archive/{preview.archived_as}</span>
                {preview.merges.length > 0 ? ' and its requirements go into the main specs:' : '. It does not change any main spec.'}
              </p>
              {preview.merges.length > 0 && <Merges preview={preview} />}
              {preview.warnings.map(warning => <Notice key={warning} tone="warning">{warning}</Notice>)}
              <SkippedActions operation="archive" actions={preview.agent_actions} onPrompt={() => { onClose(); openChangePrompt(project, change, { kind: 'archive' }) }} />
              {(unaccepted > 0 || progress.openComments > 0) && (
                <Notice tone="neutral">
                  Your review is not finished: {[
                    unaccepted > 0 && `${unaccepted} of ${progress.total} requirements not accepted`,
                    progress.openComments > 0 && `${progress.openComments} open ${progress.openComments === 1 ? 'comment' : 'comments'}`,
                  ].filter(Boolean).join(', ')}. You can archive anyway.
                </Notice>
              )}
              {preview.unfinished_tasks && (
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded-md border border-(--color-warning)/40 bg-(--color-warning)/10 px-3 py-2 text-(--color-fg)">
                  <label htmlFor="archive-unfinished" className="flex min-w-0 flex-1 basis-56 items-start gap-2">
                    <input
                      id="archive-unfinished" type="checkbox" checked={allowUnfinished} onChange={event => setAllowUnfinished(event.target.checked)}
                      className="mt-1 accent-(--color-accent)"
                    />
                    <span>This change has unfinished tasks. Archive it anyway.</span>
                  </label>
                  <Button size="xs" onClick={() => { onClose(); onShow('tasks') }}>Open the tasks</Button>
                </div>
              )}
              <p className="text-xs text-(--color-fg-subtle)">
                There is no undo here.{gitViews && ' If the project is in Git, you can go back to the last commit.'}
              </p>
            </>
          )}
        </Dialog.Body>
        <Dialog.Footer>
          <Button variant="ghost" size="sm" disabled={archiving} onClick={onClose}>{preview?.refusal ? 'Close' : 'Cancel'}</Button>
          {!preview?.refusal && (
            <Button
              variant="primary" size="sm" loading={archiving} disabled={!ready || (preview.unfinished_tasks && !allowUnfinished)}
              onClick={() => { if (preview) void archive(preview) }}
            >
              Archive change
            </Button>
          )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}

/** What happens to each main spec, requirement by requirement. */
export function Merges({ preview }: { preview: ArchivePreview }) {
  const merges = useMemo(() => preview.merges.map(summariseMerge), [preview])
  return <ul className="space-y-2">{merges.map(merge => <Merge key={merge.id} merge={merge} />)}</ul>
}

function Merge({ merge: { id, isNew, isRemoved, requirements, purpose } }: { merge: MergeSummary }) {
  return (
    <li className="rounded-md border border-(--color-border)">
      <div className="flex items-center gap-2 border-b border-(--color-border) px-3 py-2">
        <span className="truncate font-mono text-xs font-medium text-(--color-fg)">{id}</span>
        {isNew && <Chip tone="success">New spec</Chip>}
        {isRemoved && <Chip tone="danger">Spec is deleted</Chip>}
      </div>
      {purpose.length > 0 && (
        <div className="border-b border-(--color-border) px-3 py-2 text-sm text-(--color-fg) last:border-b-0"><Lines lines={purpose} /></div>
      )}
      <ul>
        {requirements.map(({ name, operation, view }) => (
          <li key={`${operation} ${name}`} className="border-b border-(--color-border) last:border-b-0">
            <details>
              <summary className="cursor-pointer px-3 py-1.5 text-sm text-(--color-fg) hover:bg-(--color-surface-hi)">
                <span className="ml-1 inline-flex items-center gap-2 align-middle"><OperationChip operation={operation} />{name}</span>
              </summary>
              <div className="px-4 pb-3 pt-1"><RequirementText view={view} /></div>
            </details>
          </li>
        ))}
      </ul>
    </li>
  )
}
