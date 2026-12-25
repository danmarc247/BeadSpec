import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Task } from '../../bindings'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { invalidateSpecs } from '../../hooks/useSpecReview'
import { statusChange } from '../../lib/actions/issueActions'
import { failureText } from '../../lib/errorMessage'
import { archiveChanges, describeEffect, previewChanges, type ArchiveResult, type ChangePreview } from '../../lib/openspec/archiveRun'
import type { FinishedChange } from '../../lib/openspec/cleanup'
import { openProjectPrompt } from '../../stores/changePrompt'
import { useGitViews } from '../../stores/moduleSettings'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { Merges } from './ArchiveDialog'
import { allActions, SkippedActions } from './LifecycleActions'
import { Notice, ProgressBar } from './parts'
import { StoreLine } from './PlanningStore'

interface ArchiveSeveralDialogProps {
  project: string
  changes: readonly FinishedChange[]
  onClose: () => void
  onOpen: (change: string) => void
}

type Phase =
  | { step: 'preview'; done: number }
  | { step: 'ask'; previews: ChangePreview[] }
  | { step: 'archive'; total: number; done: number; stopping: boolean }
  | { step: 'done'; results: ArchiveResult[] }

const countChanges = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'change' : 'changes'}`

/** Shows what archiving these changes does, asks, and archives them one after another. */
export function ArchiveSeveralDialog({ project, changes, onClose, onOpen }: ArchiveSeveralDialogProps) {
  const client = useQueryClient()
  const gitViews = useGitViews()
  const { review } = useIssueChanges()
  const [phase, setPhase] = useState<Phase>({ step: 'preview', done: 0 })
  const abort = useRef<AbortController | null>(null)
  const main = useRef<HTMLButtonElement>(null)
  const isArchiving = phase.step === 'archive'

  const startPreview = useCallback(async () => {
    const stop = new AbortController()
    abort.current = stop
    const previews = await previewChanges(project, changes.map(change => change.info.name), {
      signal: stop.signal, onProgress: done => { if (!stop.signal.aborted) setPhase({ step: 'preview', done }) },
    })
    if (!stop.signal.aborted) setPhase({ step: 'ask', previews })
  }, [project, changes])

  useEffect(() => {
    void startPreview()
    return () => abort.current?.abort()
  }, [startPreview])

  // The button that had the focus is gone with the last step.
  useEffect(() => { if (phase.step !== 'preview') main.current?.focus() }, [phase.step])

  const archive = async (previews: ChangePreview[]) => {
    const stop = new AbortController()
    abort.current = stop
    setPhase({ step: 'archive', total: previews.length, done: 0, stopping: false })
    const results = await archiveChanges(project, previews, {
      signal: stop.signal, onProgress: done => setPhase(current => (current.step === 'archive' ? { ...current, done } : current)),
    })
    setPhase({ step: 'done', results })
    await Promise.all([invalidateSpecs(client, project), invalidateProjectData(client, project)])
  }

  const possible = phase.step === 'ask' ? phase.previews.filter(({ problem }) => problem === null) : []
  const archived = new Set(phase.step === 'done' ? phase.results.filter(({ outcome }) => outcome.kind === 'archived').map(({ name }) => name) : [])
  const openEpics = changes.flatMap(({ info, openEpic }): Task[] => (openEpic && archived.has(info.name) ? [openEpic] : []))

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !isArchiving) onClose() }}>
      <Dialog.Content size="wide" aria-describedby={undefined} data-tour={phase.step === 'ask' ? 'openspec-archive-several' : undefined}>
        <Dialog.Header>Archive {countChanges(changes.length)}</Dialog.Header>
        {/* The list scrolls and can be without a control, so it needs a tab stop. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <div tabIndex={0} role="region" aria-label="Changes to archive" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm text-(--color-fg-muted) focus-visible:outline-offset-[-2px]">
          <StoreLine project={project} />
          {phase.step === 'preview' && (
            <Running text="Trying the changes on a copy of your specs…" done={phase.done} total={changes.length} note="Your files stay as they are." />
          )}
          {phase.step === 'ask' && (
            <>
              {possible.length > 0 && (
                <p className="text-(--color-fg)">
                  The requirements of each change go into the main specs, and its folder moves to <span className="break-words font-mono text-xs">openspec/changes/archive/</span>. Issues in Beads stay as they are.
                </p>
              )}
              <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
                {phase.previews.map(change => <PreviewRow key={change.name} change={change} onOpen={() => { onClose(); onOpen(change.name) }} />)}
              </ul>
              <SkippedActions
                operation="archive" actions={allActions(possible.flatMap(({ preview }) => (preview ? [preview.agent_actions] : [])))}
                onPrompt={() => { onClose(); openProjectPrompt(project, 'bulk-archive', possible.map(({ name }) => name)) }}
              />
              <p className="text-xs text-(--color-fg-subtle)">
                There is no undo here.{gitViews && ' If the project is in Git, you can go back to the last commit.'}
              </p>
            </>
          )}
          {phase.step === 'archive' && (
            <Running
              text="Archiving…" done={phase.done} total={phase.total}
              note={phase.stopping ? 'The change under way is finished first.' : 'Stop keeps what is already archived.'}
            />
          )}
          {phase.step === 'done' && (
            <>
              <p role="status" className="text-(--color-fg)">{archived.size.toLocaleString()} of {countChanges(phase.results.length)} archived.</p>
              <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
                {phase.results.map(result => <ResultRow key={result.name} result={result} />)}
              </ul>
              {openEpics.length > 0 && (
                <Notice tone="neutral" action={<Button size="xs" onClick={() => { onClose(); review(project, openEpics, statusChange('closed')) }}>Close {openEpics.length === 1 ? openEpics[0].id : `${openEpics.length} epics`}…</Button>}>
                  {openEpics.length === 1 ? 'The epic of an archived change is still open.' : `The epics of ${openEpics.length} archived changes are still open.`}
                </Notice>
              )}
              {archived.size > 0 && <p className="text-xs">The moved folders and changed specs are plain files. Commit them if the project is in Git.</p>}
            </>
          )}
        </div>
        <Dialog.Footer>
          {phase.step === 'archive' ? (
            <Button
              ref={main} size="sm" aria-disabled={phase.stopping || undefined}
              onClick={() => { abort.current?.abort(); setPhase({ ...phase, stopping: true }) }}
            >
              {phase.stopping ? 'Stopping…' : 'Stop'}
            </Button>
          ) : phase.step === 'done' ? (
            <Button ref={main} size="sm" variant="primary" onClick={onClose}>Done</Button>
          ) : (
            <>
              <Button ref={main} size="sm" onClick={onClose}>{phase.step === 'ask' && possible.length === 0 ? 'Close' : 'Cancel'}</Button>
              {(phase.step === 'preview' || possible.length > 0) && (
                <Button size="sm" variant="primary" disabled={phase.step === 'preview'} onClick={() => void archive(possible)}>
                  Archive {countChanges(phase.step === 'preview' ? changes.length : possible.length)}
                </Button>
              )}
            </>
          )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}

function Running({ text, done, total, note }: { text: string; done: number; total: number; note: string }) {
  return (
    <div className="space-y-2">
      <p role="status" className="text-(--color-fg)">{text}</p>
      <ProgressBar label={text} value={done} max={total} />
      <p className="text-xs">{done.toLocaleString()} of {total.toLocaleString()} done. {note}</p>
    </div>
  )
}

const Name = ({ children }: { children: string }) => <p className="break-words font-mono text-xs leading-6 font-medium text-(--color-fg)">{children}</p>

function PreviewRow({ change: { name, preview, problem }, onOpen }: { change: ChangePreview; onOpen: () => void }) {
  return (
    <li className="space-y-1.5 px-3 py-2">
      <Name>{name}</Name>
      {problem !== null
        ? <Notice tone="danger" action={<Button size="xs" aria-label={`Open ${name}`} onClick={onOpen}>Open</Button>}><p>It cannot be archived and is left out.</p><p className="mt-1 whitespace-pre-wrap text-(--color-fg-muted)">{problem}</p></Notice>
        : preview && (
          <>
            {preview.merges.length === 0 ? <p className="text-xs">{describeEffect(preview)}</p> : (
              <details>
                <summary className="cursor-pointer text-xs">{describeEffect(preview)}</summary>
                <div className="mt-2"><Merges preview={preview} /></div>
              </details>
            )}
            {preview.warnings.map(warning => <Notice key={warning} tone="warning">{warning}</Notice>)}
          </>
        )}
    </li>
  )
}

function ResultRow({ result: { name, outcome } }: { result: ArchiveResult }) {
  return (
    <li className="flex items-start gap-2 px-3 py-2">
      <Icon
        name={outcome.kind === 'archived' ? 'CircleCheck' : outcome.kind === 'failed' ? 'CircleX' : 'CircleMinus'}
        className={outcome.kind === 'archived' ? 'mt-1 shrink-0 text-(--color-success)' : outcome.kind === 'failed' ? 'mt-1 shrink-0 text-(--color-danger)' : 'mt-1 shrink-0 text-(--color-fg-subtle)'}
      />
      <div className="min-w-0">
        <Name>{name}</Name>
        <p className="text-xs break-words whitespace-pre-wrap">
          {outcome.kind === 'archived' ? `Archived as ${outcome.as}` : outcome.kind === 'failed' ? failureText('Not archived.', outcome.error) : 'Not started'}
        </p>
      </div>
    </li>
  )
}
