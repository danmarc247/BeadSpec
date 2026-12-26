import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { revealItemInDir } from '@tauri-apps/plugin-opener'
import type { ChangeWorktree, WorktreeRemoveOutcome } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { isSshProject } from '../../lib/projectPath'
import { useOpenInEditor } from '../editor/useOpenInEditor'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { useToast } from '../../stores/toasts'
import { Chip, Notice, Section } from './parts'

export const worktreesKey = (project: string, change: string) => ['openspec-worktrees', project, change] as const

interface WorktreePanelProps {
  project: string
  change: string
  /** Optional relative file path inside the worktree to open in the editor. */
  editorPath?: string
  canWrite?: boolean
  compact?: boolean
  onWorktreeChange?: (worktree: ChangeWorktree | null) => void
}

type PendingConfirm = Extract<WorktreeRemoveOutcome, { outcome: 'needs_confirmation' }>

/** Manages the dedicated Git/Beads worktree for an OpenSpec change. */
export function WorktreePanel({
  project,
  change,
  editorPath,
  canWrite = true,
  compact = false,
  onWorktreeChange,
}: WorktreePanelProps) {
  const client = useQueryClient()
  const { toast } = useToast()
  const openEditor = useOpenInEditor()
  const [baseRef, setBaseRef] = useState('')
  const [confirmRemove, setConfirmRemove] = useState<PendingConfirm | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const remote = isSshProject(project)
  const query = useQuery({
    queryKey: worktreesKey(project, change),
    queryFn: () => unwrap(commands.listChangeWorktrees(project, change)),
    enabled: !remote,
  })

  const active = query.data?.[0] ?? null

  const createMutation = useMutation({
    mutationFn: () => unwrap(commands.createChangeWorktree(project, change, baseRef.trim() || null)),
    onSuccess: created => {
      setActionError(null)
      setBaseRef('')
      client.setQueryData(worktreesKey(project, change), [created])
      onWorktreeChange?.(created)
      toast(`Worktree ready at ${created.branch ?? created.path}`)
    },
    onError: error => setActionError(String(error)),
  })

  const removeMutation = useMutation({
    mutationFn: ({ path, confirmed }: { path: string; confirmed: boolean }) =>
      unwrap(commands.removeChangeWorktree(project, change, path, confirmed)),
    onSuccess: result => {
      setActionError(null)
      if (result.outcome === 'needs_confirmation') {
        setConfirmRemove(result)
        return
      }
      setConfirmRemove(null)
      client.setQueryData(worktreesKey(project, change), [])
      onWorktreeChange?.(null)
      toast('Worktree removed')
    },
    onError: error => setActionError(String(error)),
  })

  const copyPath = async (path: string) => {
    try {
      await navigator.clipboard.writeText(path)
      toast('Copied worktree path')
    } catch {
      toast('Could not copy the worktree path')
    }
  }

  const revealFolder = async (path: string) => {
    try {
      await revealItemInDir(path)
    } catch {
      toast('Could not reveal the worktree folder')
    }
  }

  const openInEditor = async (worktree: ChangeWorktree) => {
    const filePath = editorPath ?? `openspec/changes/${change}/proposal.md`
    await openEditor({ project_path: worktree.path, root: 'project', path: filePath, line: null })
  }

  const content = remote ? (
    <p className="text-sm text-(--color-fg-muted)">
      Change worktrees are available for local projects only.
    </p>
  ) : query.isPending ? (
    <Skeleton className="h-16 w-full rounded-md" />
  ) : query.error ? (
    <Notice tone="warning" role="alert" action={<Button size="xs" onClick={() => void query.refetch()}>Try again</Button>}>
      Could not read change worktrees. {String(query.error)}
    </Notice>
  ) : active ? (
    <div className="space-y-3 rounded-lg border border-(--color-border) bg-(--color-surface) p-3.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Icon name="GitBranch" size="sm" className="text-(--color-accent)" />
          <span className="truncate font-mono text-xs font-medium text-(--color-fg)">
            {active.branch ?? 'Detached HEAD'}
          </span>
          {active.head && (
            <span className="font-mono text-2xs text-(--color-fg-subtle)">{active.head.slice(0, 7)}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone={active.is_dirty ? 'warning' : 'success'}>
            {active.is_dirty
              ? `${active.uncommitted_count} uncommitted`
              : 'Clean'}
          </Chip>
          {active.unpushed_commits > 0 && (
            <Chip tone="info">
              {active.unpushed_commits} unmerged {active.unpushed_commits === 1 ? 'commit' : 'commits'}
            </Chip>
          )}
        </div>
      </div>

      <p className="break-all font-mono text-xs text-(--color-fg-muted)" data-testid="worktree-path">
        {active.path}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="xs"
          variant="secondary"
          leadingIcon={<Icon name="SquarePen" size="sm" />}
          onClick={() => void openInEditor(active)}
        >
          Open in editor
        </Button>
        <Button
          size="xs"
          variant="secondary"
          leadingIcon={<Icon name="FolderOpen" size="sm" />}
          onClick={() => void revealFolder(active.path)}
        >
          Reveal folder
        </Button>
        <Button
          size="xs"
          variant="ghost"
          leadingIcon={<Icon name="Copy" size="sm" />}
          onClick={() => void copyPath(active.path)}
        >
          Copy path
        </Button>
        {canWrite && (
          <Button
            size="xs"
            variant="ghost"
            className="text-(--color-danger)"
            loading={removeMutation.isPending}
            leadingIcon={<Icon name="Trash2" size="sm" />}
            onClick={() => removeMutation.mutate({ path: active.path, confirmed: false })}
          >
            Remove worktree
          </Button>
        )}
      </div>
    </div>
  ) : (
    <div className="space-y-3 rounded-lg border border-(--color-border) bg-(--color-surface) p-3.5 text-sm">
      <p className="text-(--color-fg-muted)">
        No worktree exists for this change yet. Create one to isolate edits on branch <span className="font-mono text-xs text-(--color-fg)">change/{change.replace(/^\d{4}-\d\d-\d\d-/, '')}</span>.
      </p>
      {canWrite && (
        <div className="flex flex-wrap items-end gap-2">
          {!compact && (
            <label className="min-w-[10rem] flex-1 text-xs font-medium text-(--color-fg-muted)">
              Base ref (optional)
              <input
                type="text"
                value={baseRef}
                onChange={event => setBaseRef(event.target.value)}
                placeholder="HEAD"
                className="mt-1 block h-7 w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-2.5 font-mono text-xs text-(--color-fg) placeholder:text-(--color-fg-subtle) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-accent)"
              />
            </label>
          )}
          <Button
            size="xs"
            variant="secondary"
            loading={createMutation.isPending}
            leadingIcon={<Icon name="FolderPlus" size="sm" />}
            onClick={() => createMutation.mutate()}
          >
            Create worktree
          </Button>
        </div>
      )}
    </div>
  )

  return (
    <div data-tour="openspec-worktree-panel" className="space-y-2">
      {compact ? content : <Section title="Change worktree">{content}</Section>}
      {actionError && (
        <Notice tone="danger" role="alert">
          {actionError}
        </Notice>
      )}

      <Dialog.Root open={confirmRemove !== null} onOpenChange={open => { if (!open) setConfirmRemove(null) }}>
        <Dialog.Content size="form" data-tour="worktree-remove-confirm">
          <Dialog.Header>Remove worktree with unsaved work?</Dialog.Header>
          <Dialog.Body className="space-y-3">
            {confirmRemove && (
              <>
                <p className="text-(--color-fg)">{confirmRemove.reason}</p>
                <p className="break-all font-mono text-xs text-(--color-fg-muted)">{confirmRemove.path}</p>
                {confirmRemove.dirty_files.length > 0 && (
                  <div className="rounded-md border border-(--color-border) bg-(--color-bg) p-2.5">
                    <p className="mb-1 text-xs font-medium text-(--color-fg)">Uncommitted files</p>
                    <ul className="max-h-36 space-y-0.5 overflow-y-auto font-mono text-xs text-(--color-fg-muted)">
                      {confirmRemove.dirty_files.map(file => (
                        <li key={file}>{file}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {confirmRemove.unpushed_commits > 0 && (
                  <Notice tone="warning">
                    {confirmRemove.unpushed_commits} unmerged {confirmRemove.unpushed_commits === 1 ? 'commit exists' : 'commits exist'} only on this worktree branch.
                  </Notice>
                )}
              </>
            )}
          </Dialog.Body>
          <Dialog.Footer>
            <Button variant="secondary" size="sm" onClick={() => setConfirmRemove(null)}>
              Keep worktree
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={removeMutation.isPending}
              onClick={() => {
                if (confirmRemove) {
                  removeMutation.mutate({ path: confirmRemove.path, confirmed: true })
                }
              }}
            >
              Remove worktree anyway
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  )
}
