import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { closeTask, listMergedOrphans } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { VIEW_ONLY_EXPLANATION } from '../../lib/projectGovernance'
import { visibleText } from '../../lib/visibleText'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

/**
 * Lists open Beads issues referenced by merged git commits (`bd orphans`) and offers
 * a confirmed batch action to close the selected orphans.
 */
export function OrphansPanel({ project }: { project: string }) {
  const { openTask } = useOpenTask()
  const isViewOnly = useIsViewOnly(project)
  const queryClient = useQueryClient()

  const orphansQuery = useQuery({
    queryKey: ['merged-orphans', project],
    queryFn: () => listMergedOrphans(project),
    staleTime: 30_000,
  })

  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [confirming, setConfirming] = useState(false)
  const [closing, setClosing] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const orphans = useMemo(() => orphansQuery.data ?? [], [orphansQuery.data])
  const selectedIds = useMemo(
    () => orphans.filter(orphan => selected.has(orphan.id)).map(orphan => orphan.id),
    [orphans, selected],
  )
  const allSelected = orphans.length > 0 && selectedIds.length === orphans.length

  const toggleOne = (id: string) => {
    setConfirming(false)
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    setConfirming(false)
    setSelected(allSelected ? new Set() : new Set(orphans.map(orphan => orphan.id)))
  }

  const handleCloseSelected = async () => {
    if (selectedIds.length === 0 || isViewOnly || closing) return
    setClosing(true)
    setFeedback(null)
    let closedCount = 0
    const errors: string[] = []

    for (const id of selectedIds) {
      try {
        await closeTask(project, id)
        closedCount += 1
      } catch (error) {
        errors.push(`${id}: ${errorMessage(error, 'failed to close')}`)
      }
    }

    setClosing(false)
    setConfirming(false)
    setSelected(new Set())

    if (errors.length === 0) {
      setFeedback({
        tone: 'ok',
        text: `Closed ${closedCount} ${closedCount === 1 ? 'orphan issue' : 'orphan issues'}.`,
      })
    } else if (closedCount > 0) {
      setFeedback({
        tone: 'error',
        text: `Closed ${closedCount}, failed ${errors.length}: ${errors[0]}`,
      })
    } else {
      setFeedback({
        tone: 'error',
        text: `Could not close selected orphans: ${errors[0]}`,
      })
    }

    if (closedCount > 0) {
      await Promise.all([
        invalidateProjectData(queryClient, project),
        queryClient.invalidateQueries({ queryKey: ['merged-orphans', project] }),
      ])
    }
  }

  if (orphansQuery.isPending) return null
  if (orphansQuery.isError) return null
  if (orphans.length === 0 && !feedback) return null

  return (
    <section aria-label="Merged orphans" data-testid="orphans-panel">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-(--color-fg)">Merged orphans</h3>
        {orphans.length > 1 && (
          <Button variant="ghost" size="xs" onClick={toggleAll} disabled={closing}>
            {allSelected ? 'Clear selection' : 'Select all'}
          </Button>
        )}
      </div>
      <div className="rounded-lg border border-transparent bg-(--color-surface) p-4 shadow-(--shadow-panel)">
        {orphans.length > 0 && (
          <>
            <p className="mb-3 text-xs text-(--color-fg-muted)">
              These open issues are referenced in git commits. Select any finished issues to close them.
            </p>
            <ul className="divide-y divide-(--color-border)">
              {orphans.map(orphan => {
                const isChecked = selected.has(orphan.id)
                return (
                  <li key={orphan.id} className="flex items-start gap-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`Select ${orphan.id}`}
                      checked={isChecked}
                      disabled={isViewOnly || closing}
                      onChange={() => toggleOne(orphan.id)}
                      className="mt-1 size-4 shrink-0 rounded-sm accent-(--color-accent)"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <Button
                          variant="link"
                          size="xs"
                          onClick={() => openTask(orphan.id, { pin: true })}
                          className="h-auto p-0 text-left text-sm font-normal text-(--color-fg)"
                        >
                          {visibleText(orphan.title)}
                        </Button>
                        <span className="shrink-0 font-mono text-xs text-(--color-fg-subtle)">
                          {orphan.id}
                        </span>
                      </div>
                      {(orphan.commit_ref || orphan.detail) && (
                        <p className="mt-0.5 text-xs text-(--color-fg-muted)">
                          {orphan.commit_ref && (
                            <span className="mr-2 font-mono text-(--color-fg-subtle)">
                              {orphan.commit_ref}
                            </span>
                          )}
                          {orphan.detail && visibleText(orphan.detail)}
                        </p>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-(--color-border) pt-3">
              {isViewOnly ? (
                <p className="text-xs text-(--color-fg-muted)">{VIEW_ONLY_EXPLANATION}</p>
              ) : confirming ? (
                <div data-testid="orphans-close-confirm" className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-(--color-fg)">
                    Close {selectedIds.length} selected {selectedIds.length === 1 ? 'orphan' : 'orphans'}?
                  </span>
                  <Button
                    variant="primary"
                    size="xs"
                    loading={closing}
                    onClick={() => void handleCloseSelected()}
                  >
                    Confirm close
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={closing}
                    onClick={() => setConfirming(false)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={selectedIds.length === 0 || isViewOnly || closing}
                  leadingIcon={<Icon name="CircleCheck" size="sm" />}
                  onClick={() => setConfirming(true)}
                >
                  Close selected orphans{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}
                </Button>
              )}
            </div>
          </>
        )}

        {feedback && (
          <p
            role="status"
            className={
              feedback.tone === 'error'
                ? 'mt-2 text-xs text-(--color-danger-fg)'
                : 'mt-2 text-xs text-(--color-fg-muted)'
            }
          >
            {feedback.text}
          </p>
        )}
      </div>
    </section>
  )
}
