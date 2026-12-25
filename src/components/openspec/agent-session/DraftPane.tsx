import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { AgentDriverKind, ChangeSource, DraftFilePreview } from '../../../bindings'
import { invalidateSpecs } from '../../../hooks/useSpecReview'
import { commands, unwrap } from '../../../ipc'
import { cn } from '../../../lib/cn'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { useToast } from '../../ui/useToast'
import { Chip, Notice } from '../parts'
import {
  DRIVER_LABELS,
  buildDraftFromNotes,
  type SessionDecision,
  type SessionDraft,
  type SessionNote,
  type SessionQuestion,
} from './agentSessionUtils'

interface DraftPaneProps {
  project: string
  change: string
  source: ChangeSource | undefined
  canWrite: boolean
  driver: AgentDriverKind
  externalConfirmed: boolean
  agentDraft: SessionDraft | null
  notes: readonly SessionNote[]
  decisions: readonly SessionDecision[]
  questions: readonly SessionQuestion[]
  isBusy: boolean
  onGenerateDraft: () => void
  onOpenBuild: () => void
}

export function DraftPane({
  project,
  change,
  source,
  canWrite,
  driver,
  externalConfirmed,
  agentDraft,
  notes,
  decisions,
  questions,
  isBusy,
  onGenerateDraft,
  onOpenBuild,
}: DraftPaneProps) {
  const client = useQueryClient()
  const { toast } = useToast()
  const [selectedPaths, setSelectedPaths] = useState<Record<string, boolean>>({})
  const [activePath, setActivePath] = useState<string | null>(null)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [appliedPaths, setAppliedPaths] = useState<string[]>([])

  const fallbackDraft = buildDraftFromNotes(change, notes, decisions, questions)
  const draft = agentDraft ?? fallbackDraft
  const files = draft.files
  const currentFile: DraftFilePreview | undefined =
    files.find(file => file.path === activePath) ?? files[0]

  const existingContent = (relativePath: string): string | null => {
    if (!source) return null
    const full = `openspec/changes/${change}/${relativePath}`
    const doc = source.documents.find(item => item.path === full)
    if (doc) return doc.text
    const cap = source.capabilities.find(item => item.delta.path === full)
    return cap?.delta.text ?? null
  }

  const isSelected = (path: string) => selectedPaths[path] ?? true
  const chosenFiles = files.filter(file => isSelected(file.path))
  const isExternal = DRIVER_LABELS[driver].external
  const canGenerate = !isBusy && (!isExternal || externalConfirmed)

  const applyMutation = useMutation({
    mutationFn: async (targets: readonly DraftFilePreview[]) => {
      const saved: string[] = []
      for (const file of targets) {
        const fullPath = `openspec/changes/${change}/${file.path}`
        const current = await unwrap(commands.readPlanningFile(project, fullPath))
        const result = await unwrap(
          commands.savePlanningFile(project, fullPath, file.content, current?.hash ?? null, true),
        )
        if (result.outcome === 'conflict') {
          throw new Error(`${file.path} changed on disk before it could be saved.`)
        }
        if (result.outcome === 'problems') {
          throw new Error(result.errors.join(' ') || `Could not save ${file.path}.`)
        }
        saved.push(file.path)
      }
      return saved
    },
    onSuccess: saved => {
      setApplyError(null)
      setAppliedPaths(saved)
      void invalidateSpecs(client, project)
      toast(`Applied ${saved.length} draft ${saved.length === 1 ? 'file' : 'files'}`)
    },
    onError: error => setApplyError(String(error)),
  })

  const currentExisting = currentFile ? existingContent(currentFile.path) : null

  return (
    <div data-tour="openspec-agent-draft" className="@container flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl space-y-4 p-4 @sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="text-base font-semibold text-(--color-fg)">Draft & Outline</h3>
            <p className="text-sm text-(--color-fg-muted)">{draft.summary}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant="secondary"
              disabled={!canGenerate}
              loading={isBusy}
              leadingIcon={<Icon name="WandSparkles" size="sm" />}
              onClick={onGenerateDraft}
            >
              Generate draft from notes
            </Button>
            {canWrite && (
              <Button
                size="xs"
                variant="primary"
                disabled={chosenFiles.length === 0 || applyMutation.isPending}
                loading={applyMutation.isPending}
                leadingIcon={<Icon name="Check" size="sm" />}
                onClick={() => applyMutation.mutate(chosenFiles)}
              >
                Apply selected ({chosenFiles.length})
              </Button>
            )}
            <Button size="xs" variant="ghost" onClick={onOpenBuild}>
              Go to Build
            </Button>
          </div>
        </div>

        {appliedPaths.length === 0 ? (
          <Notice tone="info">
            Nothing has been written yet. Review each proposed file below, untick anything you want to keep as-is, and click Apply selected.
          </Notice>
        ) : (
          <Notice tone="success" role="status">
            Saved {appliedPaths.join(', ')} inside <span className="font-mono text-xs">openspec/changes/{change}/</span>.
          </Notice>
        )}

        {applyError && (
          <Notice tone="danger" role="alert">
            {applyError}
          </Notice>
        )}

        <div className="grid gap-4 @2xl:grid-cols-[16rem_minmax(0,1fr)]">
          {/* File checklist */}
          <div className="space-y-1.5 rounded-lg border border-(--color-border) bg-(--color-surface) p-2.5">
            <p className="px-1.5 pb-1 text-xs font-semibold uppercase tracking-wide text-(--color-fg-subtle)">
              Proposed files ({files.length})
            </p>
            <ul className="space-y-1">
              {files.map(file => {
                const selected = isSelected(file.path)
                const active = currentFile?.path === file.path
                const exists = existingContent(file.path) !== null
                return (
                  <li
                    key={file.path}
                    className={cn(
                      'flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs',
                      active
                        ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-fg)'
                        : 'border-transparent hover:bg-(--color-surface-hi) text-(--color-fg)',
                    )}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Include ${file.path}`}
                      checked={selected}
                      onChange={event => setSelectedPaths(prev => ({ ...prev, [file.path]: event.target.checked }))}
                      className="accent-(--color-accent)"
                    />
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setActivePath(file.path)}
                      className="min-w-0 flex-1 justify-start truncate px-1 font-mono text-xs text-(--color-fg)"
                    >
                      {file.path}
                    </Button>
                    <Chip tone={exists ? 'info' : 'success'}>
                      {exists ? 'Changed' : 'New'}
                    </Chip>
                  </li>
                )
              })}
            </ul>
          </div>

          {/* Diff / Preview pane */}
          {currentFile && (
            <div className="min-w-0 space-y-3 rounded-lg border border-(--color-border) bg-(--color-surface) p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--color-border) pb-2">
                <span className="break-all font-mono text-xs font-semibold text-(--color-fg)">
                  openspec/changes/{change}/{currentFile.path}
                </span>
                <Chip tone={currentExisting === null ? 'success' : 'info'}>
                  {currentExisting === null ? 'New file' : 'Updates existing file'}
                </Chip>
              </div>

              <div className={cn('grid gap-3', currentExisting !== null && '@xl:grid-cols-2')}>
                {currentExisting !== null && (
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-medium text-(--color-fg-subtle)">Current file</p>
                    <pre className="max-h-80 overflow-auto rounded-md border border-(--color-border) bg-(--color-bg) p-3 font-mono text-xs leading-5 text-(--color-fg-muted)">
                      {currentExisting}
                    </pre>
                  </div>
                )}
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-medium text-(--color-fg-subtle)">Proposed draft</p>
                  <pre className="max-h-80 overflow-auto rounded-md border border-(--color-border) bg-(--color-bg) p-3 font-mono text-xs leading-5 text-(--color-fg)">
                    {currentFile.content}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
