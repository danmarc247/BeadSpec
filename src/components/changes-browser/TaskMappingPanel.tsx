import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { ChangeTaskMapping } from '../../bindings'
import { useSettings } from '../../contexts/SettingsContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useActiveProject } from '../../hooks/useProject'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { useTasksValue } from '../../hooks/useTasks'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { buildTaskContextPack, getChangeTaskMapping, syncMissingBeadsTasks } from '../../ipc'
import { isSshProject } from '../../lib/projectPath'
import { useCopyFeedback } from '../../lib/usability/useCopyFeedback'
import { errorMessage } from '../../lib/errorMessage'
import { STATUS_PALETTE } from '../../lib/palettes'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useToast } from '../../stores/toasts'

interface TaskMappingPanelProps {
  changeSlug: string
  epicId: string
  isReadOnly?: boolean
}

export function TaskMappingPanel({ changeSlug, epicId, isReadOnly = false }: TaskMappingPanelProps) {
  const project = useActiveProject()
  const isViewOnly = useIsViewOnly(project) || isReadOnly
  const { openTask } = useOpenTask()
  const queryClient = useQueryClient()
  const taskRevisionKey = useTasksValue(tasks => tasks.length)
  const [mapping, setMapping] = useState<ChangeTaskMapping | null>(null)
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { toast } = useToast()
  const { copiedKey, copy } = useCopyFeedback()
  const { settings } = useSettings()
  const ssh = project ? isSshProject(project) : false
  const showContextPack = settings.advancedMode && !ssh

  const handleCopyContext = async (taskNum: string) => {
    if (!project || ssh) return
    try {
      const pack = await buildTaskContextPack(project, changeSlug, taskNum, 8000)
      await copy(`ctx-${taskNum}`, pack.rendered)
      toast(`Copied ${pack.used_chars.toLocaleString()} chars of task context${pack.omitted.length > 0 ? ` (${pack.omitted.length} omitted)` : ''}`)
    } catch (err) {
      toast(`Could not build task context: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  const [syncNotice, setSyncNotice] = useState<string | null>(null)

  const loadMapping = useCallback(async (signal: { cancelled: boolean }) => {
    if (!project) return
    setLoading(true)
    setError(null)
    try {
      const next = await getChangeTaskMapping(project, changeSlug)
      if (!signal.cancelled) setMapping(next)
    } catch (err) {
      if (!signal.cancelled) setError(errorMessage(err, 'Could not load task mapping.'))
    } finally {
      if (!signal.cancelled) setLoading(false)
    }
  }, [project, changeSlug])

  useEffect(() => {
    const signal = { cancelled: false }
    void loadMapping(signal)
    return () => { signal.cancelled = true }
  }, [loadMapping, taskRevisionKey])

  const handleSync = async () => {
    if (!project || syncing || isViewOnly) return
    setSyncing(true)
    setError(null)
    setSyncNotice(null)
    try {
      const result = await syncMissingBeadsTasks(project, changeSlug, epicId)
      const createdCount = result.created.length
      if (result.errors.length > 0) {
        setSyncNotice(`Created ${createdCount} tasks with ${result.errors.length} warning(s): ${result.errors[0]}`)
      } else {
        setSyncNotice(`Synced ${createdCount} missing ${createdCount === 1 ? 'task' : 'tasks'}.`)
      }
      await invalidateProjectData(queryClient, project)
      await loadMapping({ cancelled: false })
    } catch (err) {
      setError(errorMessage(err, 'Could not sync missing tasks.'))
    } finally {
      setSyncing(false)
    }
  }

  if (loading && !mapping) {
    return (
      <div role="status" className="border-t border-(--color-border) pt-3 text-xs text-(--color-fg-subtle)">
        Loading task mapping…
      </div>
    )
  }

  if (error && !mapping) {
    return (
      <div role="alert" className="border-t border-(--color-border) pt-3 text-xs text-(--color-danger-fg)">
        {error}
      </div>
    )
  }

  const entries = mapping?.tasks ?? []
  const unboundCount = entries.filter(entry => entry.beads_issue_id == null).length

  return (
    <div
      data-testid="task-mapping-panel"
      role="region"
      aria-label="Task mapping"
      className="flex flex-col gap-2 border-t border-(--color-border) pt-3 text-xs"
    >
      {entries.length === 0 ? (
        <p className="text-(--color-fg-subtle)">No numbered tasks found in tasks.md.</p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-(--color-border)">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-(--color-border) bg-(--color-surface-hi) text-2xs text-(--color-fg-subtle)">
                <th className="px-2 py-1 font-medium">Task</th>
                <th className="px-2 py-1 font-medium">Description</th>
                <th className="px-2 py-1 font-medium">Status</th>
                <th className="px-2 py-1 font-medium">Issue</th>
                {showContextPack && <th className="px-2 py-1 font-medium">Context</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-(--color-border)">
              {entries.map(entry => {
                const statusKey = entry.beads_status ?? (entry.checked ? 'closed' : 'open')
                const palette = STATUS_PALETTE[statusKey] ?? STATUS_PALETTE.open
                const shortDesc = entry.description.length > 60
                  ? `${entry.description.slice(0, 57)}…`
                  : entry.description
                return (
                  <tr key={entry.num} className="bg-(--color-bg)">
                    <td className="whitespace-nowrap px-2 py-1 font-mono text-(--color-fg-muted)">{entry.num}</td>
                    <td className="max-w-xs truncate px-2 py-1 text-(--color-fg)" title={entry.description}>
                      {shortDesc || '—'}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1">
                      <span className={`inline-block rounded-sm border px-2 py-0.5 text-2xs ${palette.bg} ${palette.text} ${palette.border}`}>
                        {entry.beads_status ?? (entry.checked ? 'checked' : 'unbound')}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2 py-1 font-mono">
                      {entry.beads_issue_id ? (
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-label={`Open issue ${entry.beads_issue_id} for task ${entry.num}`}
                          onClick={e => {
                            e.stopPropagation()
                            openTask(entry.beads_issue_id!)
                          }}
                          className="h-auto border-(--color-accent-border) bg-(--color-accent-subtle) px-2 py-0.5 font-mono text-2xs text-(--color-accent-text)"
                        >
                          {entry.beads_issue_id}
                        </Button>
                      ) : (
                        <span className="text-(--color-fg-subtle)">—</span>
                      )}
                    </td>
                    {showContextPack && (
                      <td className="whitespace-nowrap px-2 py-1">
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-label={`Copy task context for ${entry.num}`}
                          title="Copy budgeted ~8k task-scoped OpenSpec context pack (spec-ctx)"
                          onClick={e => {
                            e.stopPropagation()
                            void handleCopyContext(entry.num)
                          }}
                          className="h-auto px-2 py-0.5 text-2xs"
                        >
                          {copiedKey === `ctx-${entry.num}` ? 'Copied' : 'Context'}
                        </Button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {mapping?.has_legacy_orphans ? (
        <p className="text-(--color-fg-subtle)">Older-style import detected — sync disabled.</p>
      ) : unboundCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-(--color-fg-muted)">
            {unboundCount} {unboundCount === 1 ? 'task is' : 'tasks are'} not yet linked to a Beads issue.
          </span>
          <Button
            size="xs"
            variant="secondary"
            disabled={syncing || isViewOnly}
            loading={syncing}
            leadingIcon={<Icon name="RefreshCw" size="sm" />}
            onClick={() => void handleSync()}
          >
            Sync {unboundCount} missing {unboundCount === 1 ? 'task' : 'tasks'}
          </Button>
        </div>
      ) : null}

      {syncNotice && <p role="status" className="text-(--color-fg-muted)">{syncNotice}</p>}
      {error && <p role="alert" className="text-(--color-danger-fg)">{error}</p>}
    </div>
  )
}
