import { useState, useRef, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useWorkspaceStore } from '../../stores/workspace'
import { useShallow } from 'zustand/react/shallow'
import { Tooltip } from '../ui/Tooltip'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { useOpenTask } from '../../hooks/useOpenTask'
import { errorMessage } from '../../lib/errorMessage'
import { parsePausedNote } from '../../lib/parsePausedNote'
import {
  listChanges,
  readChangeArtifact,
  getChangeProgress,
  runOpenspecValidate,
  recordOpenspecValidation,
  listOpenspecValidations,
} from '../../ipc'
import { useRufloAvailable } from '../memory-browser/useRufloAvailable'
import type { ChangeInfo, ValidationHistoryEntry, ValidationResult } from '../../bindings'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { PlanDifferences } from '../openspec/PlanDifferences'

type ContainerMode = 'section' | 'tab'

interface OpenSpecPanelProps {
  changeName: string
  containerMode?: ContainerMode
  projectRoot: string
  taskTitle: string
  taskStatus: string
  taskLabels?: string[]
  taskNotes?: string | null
  scopeChangeChild?: { id: string; title: string } | null
  paneId?: string
  taskId?: string
}

// ---------------------------------------------------------------------------
// Drift detection helpers
// ---------------------------------------------------------------------------
/** The other way round, a tick on an open issue, is what PlanDifferences shows. */
function isClosedButUnticked(
  tasksContent: string,
  taskTitle: string,
  taskStatus: string,
): boolean {
  const titleLower = taskTitle.trim().toLowerCase()
  // Parse checkbox lines: - [ ] text  or  - [x] text
  const checkboxRe = /^\s*-\s+\[([ xX])\]\s+(.+)$/
  for (const line of tasksContent.split('\n')) {
    const m = checkboxRe.exec(line)
    if (!m) continue
    const checked = m[1].toLowerCase() === 'x'
    const text = m[2].trim().toLowerCase()
    // Fuzzy match: either substring of the other
    if (titleLower.includes(text) || text.includes(titleLower)) {
      return taskStatus === 'closed' && !checked
    }
  }
  return false
}

// ---------------------------------------------------------------------------
// Sub-section: Artifact links
// ---------------------------------------------------------------------------

function ArtifactLink({
  label,
  artifact,
  changeName,
  projectRoot,
  archived,
}: {
  label: string
  artifact: string
  changeName: string
  projectRoot: string
  archived: boolean
}) {
  const openDocTab = useWorkspaceStore((s) => s.openDocTab)
  const subdir = archived ? `archive/${changeName}` : changeName
  const filePath = `${projectRoot}/openspec/changes/${subdir}/${artifact}`

  // Check if file is readable by fetching it
  const { data: content, isError } = useQuery<string>({
    queryKey: ['openspec-artifact', projectRoot, changeName, artifact],
    queryFn: () => readChangeArtifact(projectRoot, changeName, artifact),
    retry: false,
    staleTime: 60_000,
  })

  const exists = !isError && content !== undefined

  if (!exists) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-(--color-fg-subtle) cursor-not-allowed">
        <span className="text-(--color-fg-faint)">○</span>
        <span className={archived ? 'opacity-50' : ''}>{label}</span>
      </span>
    )
  }

  return (
    <Tooltip label="Open document" description={filePath}>
      <Button
        variant="link"
        size="xs"
        onClick={() => openDocTab(changeName, artifact)}
        className={[
          'h-auto justify-start gap-1.5 text-left',
          archived
            ? 'text-(--color-fg-subtle) opacity-50 hover:opacity-75 hover:text-(--color-fg-muted)'
            : 'text-(--color-accent-text)',
        ].join(' ')}
      >
        <Icon name="ExternalLink" size="sm" className="text-(--color-fg-subtle)" />
        {label}
      </Button>
    </Tooltip>
  )
}

// ---------------------------------------------------------------------------
// Sub-section: Progress bar
// ---------------------------------------------------------------------------
function ProgressBar({
  done,
  total,
}: {
  done: number
  total: number
}) {
  if (total === 0) return null

  const pct = Math.round((done / total) * 100)
  const allDone = done === total

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-(--color-fg-muted)">Progress</span>
        <span className={allDone ? 'text-(--color-success-fg)' : 'text-(--color-fg-muted)'}>
          {done} / {total} ({pct}%)
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-(--color-surface-hi) overflow-hidden">
        <div
          className={[
            'h-full rounded-full transition-all',
            allDone ? 'bg-(--color-success)' : 'bg-(--color-accent)',
          ].join(' ')}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sub-section: Validate
// ---------------------------------------------------------------------------
function ValidateSection({
  projectRoot,
  changeName,
  archived,
}: {
  projectRoot: string
  changeName: string
  archived: boolean
}) {
  const [result, setResult] = useState<ValidationResult | null>(null)
  const [timestamp, setTimestamp] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [notRecorded, setNotRecorded] = useState<string | null>(null)
  const { available: rufloAvailable } = useRufloAvailable()
  const isViewOnly = useIsViewOnly(projectRoot)
  const queryClient = useQueryClient()

  /** Keeps the result in the project's notes. A failure must not hide the result itself. */
  async function record(outcome: ValidationResult) {
    setNotRecorded(null)
    if (!rufloAvailable || isViewOnly) return
    try {
      await recordOpenspecValidation(projectRoot, changeName, JSON.stringify(outcome))
      await queryClient.invalidateQueries({ queryKey: ['validation-history', projectRoot, changeName] })
    } catch (e) {
      setNotRecorded(errorMessage(e, 'Could not record validation.'))
    }
  }

  async function handleValidate() {
    setLoading(true)
    setErr(null)
    try {
      const r = await runOpenspecValidate(projectRoot, changeName)
      setResult(r)
      setTimestamp(new Date().toLocaleTimeString())
      void record(r)
    } catch (e) {
      const message = errorMessage(e, 'Validation failed.')
      setErr(message)
      void record({ valid: false, errors: [message] })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-(--color-fg-muted)">Validate</span>
        {!archived && (
          <Button
            variant="secondary"
            size="xs"
            onClick={handleValidate}
            disabled={loading}
            className="h-auto px-2 py-0.5"
          >
            {loading ? 'Validating…' : 'Re-validate'}
          </Button>
        )}
      </div>

      {err && (
        <div className="text-xs text-(--color-danger-fg) bg-(--color-danger-subtle) border border-(--color-danger)/40 rounded px-2 py-1">
          {err}
        </div>
      )}

      {notRecorded && (
        <div className="text-xs text-(--color-fg-muted)">Not saved to the validation history. {notRecorded}</div>
      )}

      {result === null && !err && (
        <span className="text-xs text-(--color-fg-subtle)">Not yet validated</span>
      )}

      {result !== null && (
        <div className="text-xs flex flex-col gap-1">
          <div className="flex items-center gap-1.5">
            <span
              className={result.valid ? 'text-(--color-success-fg)' : 'text-(--color-danger-fg)'}
            >
              <span role="img" aria-label={result.valid ? 'passed' : 'failed'}>
                <Icon name={result.valid ? 'Check' : 'X'} size="sm" className="inline-block" />
              </span>{' '}
              {result.valid ? 'Valid' : 'Invalid'}
            </span>
            {timestamp && (
              <span className="text-(--color-fg-subtle)">as of {timestamp}</span>
            )}
          </div>
          {!result.valid && result.errors.length > 0 && (
            <ul className="mt-1 space-y-0.5 pl-3 text-(--color-danger-fg)">
              {result.errors.map((e, i) => (
                <li key={i} className="list-disc list-outside">
                  {e}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

function ValidationHistory({ projectRoot, changeName }: { projectRoot: string; changeName: string }) {
  const [showAll, setShowAll] = useState(false)
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const rufloEnabled = useFeatureFlag('ruflo')
  const { available: rufloAvailable } = useRufloAvailable()
  const history = useQuery<ValidationHistoryEntry[]>({
    queryKey: ['validation-history', projectRoot, changeName],
    queryFn: () => listOpenspecValidations(projectRoot, changeName),
    enabled: rufloAvailable,
    staleTime: 30_000,
    retry: false,
  })
  if (!rufloEnabled) return null
  if (!rufloAvailable) {
    return <div className="text-xs text-(--color-fg-subtle)">Validation history requires the ruflo CLI.</div>
  }
  if (history.error) {
    return <div role="alert" className="text-xs text-(--color-danger-fg)">Could not load the validation history. {errorMessage(history.error, 'Unknown error')}</div>
  }
  const entries = history.data ?? []
  const visible = showAll ? entries : entries.slice(0, 5)
  return (
    <details className="rounded border border-(--color-border)/60 bg-(--color-bg)/30">
      <summary className="cursor-pointer px-2 py-1.5 text-xs text-(--color-fg-muted)">Validation history ({entries.length})</summary>
      <div className="border-t border-(--color-border)/60">
        {entries.length === 0 ? (
          <div className="px-2 py-2 text-xs text-(--color-fg-subtle)">No validations recorded yet. Choose Re-validate above.</div>
        ) : visible.map((entry, idx) => {
          const open = expanded.has(idx)
          return (
            <Button key={`${entry.ts_epoch}-${idx}`} variant="ghost" size="sm" onClick={() => setExpanded(prev => {
              const next = new Set(prev)
              if (next.has(idx)) next.delete(idx)
              else next.add(idx)
              return next
            })} className="block h-auto w-full rounded-none border-0 border-b border-(--color-border)/40 px-2 py-2 text-left text-xs">
              <div className="flex items-center gap-2">
                <span title={entry.ts_iso} className="text-(--color-fg-subtle)">{new Date(entry.ts_iso).toLocaleString()}</span>
                <span aria-label={entry.valid ? 'passed' : 'failed'} className={entry.valid ? 'text-(--color-success-fg)' : 'text-(--color-danger-fg)'}>{entry.valid ? 'pass' : 'fail'}</span>
                <span className="truncate text-(--color-fg-subtle)">{entry.valid ? 'No errors' : entry.errors[0]}</span>
              </div>
              {open && !entry.valid && <ul className="mt-1 list-disc pl-4 text-(--color-danger-fg)">{entry.errors.map(e => <li key={e}>{e}</li>)}</ul>}
            </Button>
          )
        })}
        {entries.length > 5 && (
          <Button variant="link" size="xs" onClick={() => setShowAll(v => !v)} className="h-auto px-2 py-2 text-(--color-accent-text)">{showAll ? 'Show fewer' : `Showing 5 of ${entries.length} · Show all`}</Button>
        )}
      </div>
    </details>
  )
}

function PausedBanner({ taskId, labels, notes, scopeChangeChild }: { taskId?: string; labels: string[]; notes?: string | null; scopeChangeChild?: { id: string; title: string } | null }) {
  const { openTask } = useOpenTask()
  if (!labels.includes('openspec:paused')) return null
  const reason = parsePausedNote(notes) ?? '(no reason recorded)'
  return (
    <div className="rounded border border-(--color-border-strong) bg-(--color-surface-hi) px-2 py-1.5 text-xs text-(--color-fg-muted)">
      <div>Paused: {reason}</div>
      {scopeChangeChild ? (
        <Button
          variant="link"
          size="xs"
          onClick={() => openTask(scopeChangeChild.id, { from: taskId })}
          className="mt-1 h-auto justify-start text-left text-(--color-fg-muted)"
        >
          Resolves: {scopeChangeChild.id} — {scopeChangeChild.title}
        </Button>
      ) : (
        <div className="mt-1 text-(--color-fg-muted)">No scope-change child detected yet</div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Drift warning
// ---------------------------------------------------------------------------
function DriftWarning() {
  return (
    <div className="flex items-start gap-2 text-xs rounded px-2 py-1.5 bg-(--color-warning-subtle) border border-(--color-warning)/40 text-(--color-warning-fg)">
      <Icon name="AlertTriangle" size="sm" className="flex-shrink-0" />
      <span>Drift detected: Issue is closed but the checkbox of its task is still unchecked.</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main panel body
// ---------------------------------------------------------------------------
function OpenSpecPanelBody({
  changeName,
  projectRoot,
  taskTitle,
  taskStatus,
  taskLabels = [],
  taskNotes,
  scopeChangeChild,
  taskId,
}: {
  taskId?: string
  changeName: string
  projectRoot: string
  taskTitle: string
  taskStatus: string
  taskLabels?: string[]
  taskNotes?: string | null
  scopeChangeChild?: { id: string; title: string } | null
}) {
  const openDocTab = useWorkspaceStore((s) => s.openDocTab)

  // Fetch the change info to know if it is archived
  const { data: changes } = useQuery<ChangeInfo[]>({
    queryKey: ['openspec-changes', projectRoot],
    queryFn: () => listChanges(projectRoot),
    staleTime: 60_000,
  })
  const changeInfo = changes?.find((c) => c.name === changeName)
  const archived = changeInfo?.is_archived ?? false

  // Progress
  const { data: progress } = useQuery({
    queryKey: ['openspec-progress', projectRoot, changeName],
    queryFn: () => getChangeProgress(projectRoot, changeName),
    staleTime: 60_000,
  })

  // The tasks, to see whether the one of this issue is ticked
  const taskFiles = changeInfo?.task_files.length ? changeInfo.task_files : ['tasks.md']
  const { data: tasksContent } = useQuery<string>({
    queryKey: ['openspec-artifact', projectRoot, changeName, 'tasks', ...taskFiles],
    queryFn: async () => (await Promise.all(taskFiles.map(file => readChangeArtifact(projectRoot, changeName, file)))).join('\n'),
    retry: false,
    staleTime: 60_000,
  })

  return (
    <div className="flex flex-col gap-3 text-sm">
      {/* Change name / archived badge */}
      <div className="flex items-center gap-2">
        <span className="text-xs font-mono text-(--color-fg-muted)">{changeName}</span>
        {archived && (
          <span className="text-2xs px-1.5 py-0.5 rounded-full bg-(--color-surface-hi) text-(--color-fg-muted) uppercase tracking-wide">
            archived
          </span>
        )}
      </div>

      {/* Drift warning */}
      <PausedBanner taskId={taskId} labels={taskLabels} notes={taskNotes} scopeChangeChild={scopeChangeChild} />
      {tasksContent != null && isClosedButUnticked(tasksContent, taskTitle, taskStatus) && <DriftWarning />}
      {taskId && changeInfo?.has_tasks && !archived && <PlanDifferences project={projectRoot} change={changeName} issueId={taskId} />}

      {/* Progress */}
      {progress && (
        <ProgressBar done={progress.done} total={progress.total} />
      )}
      {progress?.total === 0 && (
        <span className="text-xs text-(--color-fg-subtle)">Tasks not created yet</span>
      )}

      {/* Artifact links */}
      <div className="flex flex-col gap-1">
        <span className="text-xs text-(--color-fg-muted) mb-0.5">Artifacts</span>
        {['proposal.md', 'design.md', ...taskFiles].map((artifact) => (
          <ArtifactLink
            key={artifact}
            label={artifact}
            artifact={artifact}
            changeName={changeName}
            projectRoot={projectRoot}
            archived={archived}
          />
        ))}
      </div>

      {/* Spec links */}
      {changeInfo?.specs && changeInfo.specs.length > 0 && (
        <div>
          <div className="text-xs text-(--color-fg-subtle) mb-1">Specs</div>
          {changeInfo.specs.map((specId) => (
            <Button
              key={specId}
              variant="link"
              size="xs"
              onClick={() => openDocTab(changeName, `specs/${specId}/spec.md`)}
              className="block h-auto min-h-6 justify-start truncate text-(--color-fg-muted)"
            >
              {specId}/spec.md
            </Button>
          ))}
        </div>
      )}

      {/* Validate */}
      <ValidateSection
        projectRoot={projectRoot}
        changeName={changeName}
        archived={archived}
      />
      <ValidationHistory projectRoot={projectRoot} changeName={changeName} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Exported component
// ---------------------------------------------------------------------------
export function OpenSpecPanel({
  changeName,
  containerMode = 'section',
  projectRoot,
  taskTitle,
  taskStatus,
  taskLabels,
  taskNotes,
  scopeChangeChild,
  paneId,
  taskId,
}: OpenSpecPanelProps) {
  const { openspecExpanded, setOpenspecExpanded } = useWorkspaceStore(
    useShallow(s => ({ openspecExpanded: s.openspecExpanded, setOpenspecExpanded: s.setOpenspecExpanded }))
  )

  const storeKey = paneId && taskId ? `${paneId}:${taskId}` : null
  const isExpanded = storeKey != null ? (openspecExpanded[storeKey] ?? false) : false
  const detailsRef = useRef<HTMLDetailsElement>(null)

  // Sync DOM open state from store (handles remounts and external resets)
  useEffect(() => {
    if (detailsRef.current && storeKey != null) {
      detailsRef.current.open = isExpanded
    }
  }, [isExpanded, storeKey])

  if (containerMode === 'tab') {
    return (
      <div className="h-full overflow-y-auto p-4">
        <OpenSpecPanelBody
          changeName={changeName}
          projectRoot={projectRoot}
          taskTitle={taskTitle}
          taskStatus={taskStatus}
          taskLabels={taskLabels}
          taskNotes={taskNotes}
          scopeChangeChild={scopeChangeChild}
          taskId={taskId}
        />
      </div>
    )
  }

  // Default: collapsible section. Use ref+onToggle to persist open state across tab switches.
  return (
    <details
      ref={detailsRef}
      onToggle={(e) => {
        if (storeKey) setOpenspecExpanded(paneId!, taskId!, e.currentTarget.open)
      }}
      className="group"
    >
      <summary className="flex items-center gap-2 px-4 py-3 cursor-pointer select-none list-none">
        <span className="text-xs text-(--color-fg-subtle) group-open:rotate-90 transition-transform inline-block">
          <Icon name="ChevronRight" size="sm" />
        </span>
        <span className="text-xs font-medium text-(--color-fg-muted)">OpenSpec</span>
        <span className="text-xs text-(--color-fg-subtle) font-mono ml-1">{changeName}</span>
      </summary>
      <div className="px-4 pb-4 pt-1 border-t border-(--color-border)/40">
        <OpenSpecPanelBody
          changeName={changeName}
          projectRoot={projectRoot}
          taskTitle={taskTitle}
          taskStatus={taskStatus}
          taskLabels={taskLabels}
          taskNotes={taskNotes}
          scopeChangeChild={scopeChangeChild}
          taskId={taskId}
        />
      </div>
    </details>
  )
}
