import { memo, useState } from 'react'
import { useMutation, useMutationState, useQuery, useQueryClient, type MutationState } from '@tanstack/react-query'
import type { DoltSyncAction, DoltSyncResult } from '../../bindings'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { useActiveProject, useHasBeads } from '../../hooks/useProject'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { getDoltSyncStatus, runDoltSync } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { VIEW_ONLY_EXPLANATION } from '../../lib/projectGovernance'
import { HelpLink } from '../help/HelpLink'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'

const ACTION_COMMAND: Record<DoltSyncAction, string> = {
  pull: 'bd dolt pull',
  push: 'bd dolt push',
}

interface SyncRequest { project: string; action: DoltSyncAction }

const syncKey = (project: string | null) => ['dolt-sync', project]

/**
 * Quiet top-bar pill shown only when the active Beads project has a configured Dolt remote.
 * Opens a compact popover with status summary and confirmed Pull / Push actions.
 */
export const DoltSyncIndicator = memo(function DoltSyncIndicator() {
  const project = useActiveProject()
  const hasBeads = useHasBeads()
  const isViewOnly = useIsViewOnly(project)
  const queryClient = useQueryClient()
  const [question, setQuestion] = useState<SyncRequest | null>(null)

  const statusQuery = useQuery({
    queryKey: ['dolt-sync-status', project],
    queryFn: () => getDoltSyncStatus(project!),
    enabled: Boolean(project) && hasBeads,
    staleTime: 60_000,
    retry: false,
  })

  // A sync can still run when another project is opened, so all of it goes by the project it was started for.
  const { mutate } = useMutation({
    mutationKey: syncKey(project),
    mutationFn: ({ project: target, action }: SyncRequest) => runDoltSync(target, action),
    onSuccess: (result, { project: target }) => {
      if (!result.succeeded) return
      void queryClient.invalidateQueries({ queryKey: ['dolt-sync-status', target] })
      void invalidateProjectData(queryClient, target)
    },
  })
  const syncs = useMutationState({
    filters: { mutationKey: syncKey(project), exact: true },
    select: mutation => mutation.state as MutationState<DoltSyncResult, Error, SyncRequest>,
  })
  const sync = syncs.length > 0 ? syncs[syncs.length - 1] : undefined
  const isRunning = sync?.status === 'pending'
  const isRunningAction = (action: DoltSyncAction) => isRunning && sync.variables?.action === action
  const pendingAction = question?.project === project ? question.action : null

  const status = statusQuery.data
  if (!project || !hasBeads || !status?.has_remote) return null

  const remoteLabel = status.remote_name ?? 'remote'

  return (
    <Popover.Root
      onOpenChange={open => {
        if (!open) setQuestion(null)
      }}
    >
      <Popover.Trigger asChild>
        <Button
          variant="secondary"
          size="xs"
          data-testid="dolt-sync-indicator"
          aria-label={`Dolt sync (${remoteLabel})`}
          className="gap-1"
        >
          <Icon name="Database" size="sm" />
          <span>Dolt</span>
        </Button>
      </Popover.Trigger>
      <Popover.Content align="end" data-testid="dolt-sync-popover" className="w-80 space-y-3 p-4">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-(--color-fg)">Dolt sync</p>
            <span className="font-mono text-xs text-(--color-fg-subtle)">{remoteLabel}</span>
          </div>
          <p className="text-xs text-(--color-fg-muted)">{status.summary}</p>
        </div>

        <div className="space-y-1 rounded-md border border-(--color-border) bg-(--color-surface) p-3 text-xs text-(--color-fg-muted)">
          <p className="font-medium text-(--color-fg)">How Dolt syncing works</p>
          <p>
            Dolt is the versioned database for your issues (like Git for tasks, kept separate from code).
            <strong> Pull</strong> downloads teammates’ updates; <strong>Push</strong> shares yours.
          </p>
          <div className="pt-1">
            <HelpLink topic="beads.dolt-sync" text="Learn more about Dolt & syncing" />
          </div>
        </div>

        {isViewOnly && (
          <p className="text-xs text-(--color-fg-muted)">{VIEW_ONLY_EXPLANATION}</p>
        )}

        {pendingAction ? (
          <div
            data-testid="dolt-sync-confirm"
            className="space-y-2 rounded-md border border-(--color-border) bg-(--color-surface) p-3"
          >
            <p className="text-xs text-(--color-fg)">
              Run <code className="font-mono">{ACTION_COMMAND[pendingAction]}</code>?
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="xs"
                onClick={() => { setQuestion(null); mutate({ project, action: pendingAction }) }}
              >
                Confirm
              </Button>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setQuestion(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="xs"
              disabled={isViewOnly || isRunning}
              loading={isRunningAction('pull')}
              leadingIcon={<Icon name="ArrowDown" size="sm" />}
              onClick={() => setQuestion({ project, action: 'pull' })}
            >
              Pull (bd dolt pull)
            </Button>
            <Button
              variant="secondary"
              size="xs"
              disabled={isViewOnly || isRunning}
              loading={isRunningAction('push')}
              leadingIcon={<Icon name="ArrowUp" size="sm" />}
              onClick={() => setQuestion({ project, action: 'push' })}
            >
              Push (bd dolt push)
            </Button>
          </div>
        )}

        {sync?.data && (
          <div
            role="status"
            className="rounded-md bg-(--color-surface) p-2 text-xs text-(--color-fg-muted)"
          >
            <p className={sync.data.succeeded ? 'text-(--color-fg)' : 'text-(--color-danger-fg)'}>
              {sync.data.summary}
            </p>
          </div>
        )}

        {sync?.error && (
          <p role="alert" className="text-xs text-(--color-danger-fg)">
            {errorMessage(sync.error, 'Dolt sync failed.')}
          </p>
        )}
      </Popover.Content>
    </Popover.Root>
  )
})
