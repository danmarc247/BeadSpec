import { useState } from 'react'
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import type { DraftFilePreview, SpecFile } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { cn } from '../../../lib/cn'
import { errorMessage } from '../../../lib/errorMessage'
import { updateSessionMemory, useSessionMemory } from '../../../stores/agentSession'
import { PatchView } from '../../code-changes/PatchView'
import { textHunks } from '../../code-changes/textHunks'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'
import { useToast } from '../../../stores/toasts'
import { Chip, Notice, type Tone } from '../parts'
import { invalidatePlanning } from '../planning/saving'
import type { SessionDraft } from './agentSessionUtils'

interface DraftPaneProps {
  project: string
  change: string
  canWrite: boolean
  isViewOnly: boolean
  /** `null` until a run has written one. */
  draft: SessionDraft | null
  /** The run that wrote it. */
  runId: string | null
  warnings: readonly string[]
  isBusy: boolean
  onGenerateDraft: () => void
  onOpenBuild: () => void
}

/** A file of the draft, next to the version in the project that the user sees. */
interface Entry {
  file: DraftFilePreview
  /** `null` when there is no such file, `undefined` while that is not known. */
  current: SpecFile | null | undefined
  error: Error | null
}
type KnownEntry = Entry & { current: SpecFile | null }

const isKnown = (entry: Entry): entry is KnownEntry => entry.current !== undefined
const isSaved = ({ file, current }: Entry) => current?.text === file.content

function stateOf(entry: Entry): { label: string; tone: Tone } {
  if (entry.error) return { label: 'Not readable', tone: 'danger' }
  if (entry.current === undefined) return { label: 'Reading…', tone: 'neutral' }
  if (isSaved(entry)) return { label: 'Saved', tone: 'neutral' }
  return entry.current ? { label: 'Replaces a file', tone: 'warning' } : { label: 'New', tone: 'success' }
}

export function DraftPane({ project, change, canWrite, isViewOnly, draft, runId, warnings, isBusy, onGenerateDraft, onOpenBuild }: DraftPaneProps) {
  const client = useQueryClient()
  const { toast } = useToast()
  const { ticks } = useSessionMemory(project, change)
  const tickKey = (path: string) => `${runId}\n${path}`
  const [activePath, setActivePath] = useState<string | null>(null)
  const [replacing, setReplacing] = useState<readonly KnownEntry[] | null>(null)
  const pathOf = (file: DraftFilePreview) => `openspec/changes/${change}/${file.path}`

  const files = draft?.files ?? []
  const entries = useQueries({
    queries: files.map(file => ({
      queryKey: ['planning-file', project, pathOf(file)], queryFn: () => unwrap(commands.readPlanningFile(project, pathOf(file))),
      retry: false, staleTime: 0, gcTime: 0,
    })),
  }).map(({ data, error }, i): Entry => ({ file: files[i], current: error ? undefined : data, error }))
  const active = entries.find(({ file }) => file.path === activePath) ?? entries[0]

  // A file of the project is only replaced when the user asks for it.
  const isTicked = (entry: Entry) => isKnown(entry) && !isSaved(entry) && (ticks[tickKey(entry.file.path)] ?? entry.current === null)
  const chosen = entries.filter(isKnown).filter(isTicked)

  const tick = (path: string, isOn: boolean) =>
    updateSessionMemory(project, change, memory => ({ ticks: { ...memory.ticks, [tickKey(path)]: isOn } }))

  const apply = useMutation({
    mutationFn: async (targets: readonly KnownEntry[]) => {
      const saved: string[] = []
      const problems: string[] = []
      for (const { file, current } of targets) {
        try {
          // The hash of the version that was on screen, so that nothing unseen is overwritten.
          const result = await unwrap(commands.savePlanningFile(project, pathOf(file), file.content, current?.hash ?? null, true))
          if (result.outcome === 'saved') saved.push(file.path)
          else if (result.outcome === 'conflict') problems.push(`${file.path} changed after it was shown here, so it was not saved. Compare it again.`)
          else problems.push(`${file.path} was not saved. ${result.errors.join(' ')}`)
        } catch (error) {
          problems.push(`${file.path} was not saved. ${errorMessage(error)}`)
        }
      }
      await invalidatePlanning(client, project)
      return { saved, problems }
    },
    onSuccess: ({ saved }) => { if (saved.length > 0) toast(`Saved ${saved.length} draft ${saved.length === 1 ? 'file' : 'files'}`) },
    onSettled: () => setReplacing(null),
  })
  const { saved = [], problems = [] } = apply.data ?? {}

  return (
    <div data-tour="openspec-agent-draft" className="@container flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-4 p-4 @sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="text-base font-semibold text-(--color-fg)">Draft & Outline</h3>
            {draft && <p className="text-sm text-(--color-fg-muted)">{draft.summary}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs" variant="secondary" disabled={isViewOnly || isBusy} loading={isBusy}
              leadingIcon={<Icon name="WandSparkles" size="sm" />}
              onClick={() => { apply.reset(); onGenerateDraft() }}
            >
              Generate draft from notes
            </Button>
            {canWrite && draft && (
              <Button
                size="xs" variant="primary" disabled={isViewOnly || chosen.length === 0 || apply.isPending} loading={apply.isPending}
                leadingIcon={<Icon name="Check" size="sm" />}
                onClick={() => (chosen.some(({ current }) => current) ? setReplacing(chosen) : apply.mutate(chosen))}
              >
                Apply selected ({chosen.length})
              </Button>
            )}
            <Button size="xs" variant="ghost" onClick={onOpenBuild}>Go to Build</Button>
          </div>
        </div>

        {warnings.map((warning, i) => <Notice key={`${warning}-${i}`} tone="warning" role="status">{warning}</Notice>)}
        {problems.length > 0 && (
          <Notice tone="danger" role="alert">{problems.map(problem => <p key={problem}>{problem}</p>)}</Notice>
        )}
        {saved.length > 0 && (
          <Notice tone="success" role="status">
            Saved {saved.join(', ')} in <span className="font-mono text-xs">openspec/changes/{change}/</span>.
          </Notice>
        )}

        {!draft ? (
          <p className="rounded-lg border border-(--color-border) bg-(--color-surface) p-4 text-sm text-(--color-fg-muted)">
            There is no draft yet. Generating one sends your notes, decisions and answers to the test driver. Nothing is saved until you apply it.
          </p>
        ) : (
          <>
            {!apply.data && (
              <Notice tone="info">
                Nothing has been written yet. New files are ticked. Files that you already have are not, and BeadSpec+ asks before it replaces one.
              </Notice>
            )}
            <div className="grid gap-4 @2xl:grid-cols-[16rem_minmax(0,1fr)]">
              <div className="space-y-1.5 rounded-lg border border-(--color-border) bg-(--color-surface) p-2.5">
                <p className="px-1.5 pb-1 text-xs font-semibold text-(--color-fg-subtle)">Proposed files ({entries.length})</p>
                <ul className="space-y-1">
                  {entries.map(entry => {
                    const { path } = entry.file
                    const { label, tone } = stateOf(entry)
                    return (
                      <li
                        key={path}
                        className={cn(
                          'flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs text-(--color-fg)',
                          entry === active ? 'border-(--color-accent-border) bg-(--color-accent-subtle)' : 'border-transparent hover:bg-(--color-surface-hi)',
                        )}
                      >
                        <input
                          type="checkbox" aria-label={`Include ${path}`} checked={isTicked(entry)} disabled={!isKnown(entry) || isSaved(entry)}
                          onChange={event => tick(path, event.target.checked)} className="accent-(--color-accent)"
                        />
                        <Button
                          variant="ghost" size="xs" onClick={() => setActivePath(path)}
                          className="min-w-0 flex-1 justify-start truncate px-1 font-mono text-xs text-(--color-fg)"
                        >
                          {path}
                        </Button>
                        <Chip tone={tone}>{label}</Chip>
                      </li>
                    )
                  })}
                </ul>
              </div>
              {active && <Preview entry={active} path={pathOf(active.file)} />}
            </div>
          </>
        )}
      </div>
      {replacing && (
        <ReplaceDialog
          entries={replacing} isSaving={apply.isPending}
          onConfirm={() => apply.mutate(replacing)} onClose={() => setReplacing(null)}
        />
      )}
    </div>
  )
}

function Preview({ entry: { file, current, error }, path }: { entry: Entry; path: string }) {
  return (
    <div className="min-w-0 space-y-3 rounded-lg border border-(--color-border) bg-(--color-surface) p-4">
      <p className="border-b border-(--color-border) pb-2 break-all font-mono text-xs font-semibold text-(--color-fg)">{path}</p>
      {error && <Notice tone="danger" role="alert">This file cannot be compared, so it cannot be saved from here. {errorMessage(error)}</Notice>}
      <div className={cn('grid gap-3', current && '@xl:grid-cols-2')}>
        {current && <FileText title="Your file" text={current.text} className="text-(--color-fg-muted)" />}
        <FileText title="Draft" text={file.content} className="text-(--color-fg)" />
      </div>
    </div>
  )
}

const FileText = ({ title, text, className }: { title: string; text: string; className: string }) => (
  <div className="min-w-0 space-y-1">
    <p className="text-xs font-medium text-(--color-fg-subtle)">{title}</p>
    <pre className={cn('max-h-80 overflow-auto rounded-md border border-(--color-border) bg-(--color-bg) p-3 font-mono text-xs leading-5', className)}>{text}</pre>
  </div>
)

/** Shows what is lost before files of the project are replaced. */
function ReplaceDialog({ entries, isSaving, onConfirm, onClose }: {
  entries: readonly KnownEntry[]; isSaving: boolean; onConfirm: () => void; onClose: () => void
}) {
  const replaced = entries.filter(({ current }) => current)
  const others = entries.length - replaced.length
  const isOne = replaced.length === 1
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !isSaving) onClose() }}>
      <Dialog.Content size="wide" data-tour="openspec-draft-replace" aria-describedby={undefined}>
        <Dialog.Header>{isOne ? `Replace ${replaced[0].file.path}?` : `Replace ${replaced.length} files?`}</Dialog.Header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm text-(--color-fg)">
          <p>
            The draft takes the place of your text. Removed lines are lost unless they are in Git.
            {others > 0 && ` ${others} new ${others === 1 ? 'file is' : 'files are'} saved as well.`}
          </p>
          {replaced.map(({ file, current }) => (
            <section key={file.path} aria-label={file.path} className="overflow-hidden rounded-md border border-(--color-border) [--gutter:0.75rem]">
              <h3 className="px-3 py-2 font-mono text-xs [overflow-wrap:anywhere]">{file.path}</h3>
              <PatchView patch={{ hunks: textHunks(current?.text ?? null, file.content), shown_lines: 0, total_lines: 0, incomplete: false }} />
            </section>
          ))}
        </div>
        <Dialog.Footer>
          <Button disabled={isSaving} onClick={onClose}>{isOne ? 'Keep my file' : 'Keep my files'}</Button>
          <Button variant="danger" loading={isSaving} onClick={onConfirm}>{isOne ? 'Replace file' : 'Replace files'}</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
