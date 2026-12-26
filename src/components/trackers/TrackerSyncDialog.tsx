import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { TrackerSyncDirection, TrackerSyncPreview, TrackerSyncResult } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { issueListKey } from '../../lib/issueCache'

interface TrackerSyncDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  project: string
  facts: TrackerFacts
}

const DIRECTIONS: { value: TrackerSyncDirection; label: (name: string) => string; hint: (name: string) => string }[] = [
  {
    value: 'pull',
    label: name => `Pull from ${name}`,
    hint: name => `Import new and updated issues from ${name} into Beads.`,
  },
  {
    value: 'push',
    label: name => `Push to ${name}`,
    hint: name => `Send local bead changes up to ${name}.`,
  },
  {
    value: 'both',
    label: () => 'Two-way sync',
    hint: name => `Pull from ${name} and push local bead changes together.`,
  },
]

export function TrackerSyncDialog({ open, onOpenChange, project, facts }: TrackerSyncDialogProps) {
  const queryClient = useQueryClient()
  const [direction, setDirection] = useState<TrackerSyncDirection>('pull')
  const [preview, setPreview] = useState<TrackerSyncPreview | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const [result, setResult] = useState<TrackerSyncResult | null>(null)
  const [showRaw, setShowRaw] = useState(false)

  const loadPreview = useCallback(async (dir: TrackerSyncDirection, signal: { cancelled: boolean }) => {
    setPreviewing(true)
    setPreviewError(null)
    setPreview(null)
    setResult(null)
    setRunError(null)
    try {
      const next = await unwrap(commands.previewTrackerSync(project, facts.kind, dir))
      if (!signal.cancelled) {
        setPreview(next)
      }
    } catch (error) {
      if (!signal.cancelled) {
        setPreviewError(errorMessage(error))
      }
    } finally {
      if (!signal.cancelled) {
        setPreviewing(false)
      }
    }
  }, [facts.kind, project])

  useEffect(() => {
    if (!open) return
    const signal = { cancelled: false }
    void loadPreview(direction, signal)
    return () => {
      signal.cancelled = true
    }
  }, [open, direction, loadPreview])

  const handleConfirm = async () => {
    setRunning(true)
    setRunError(null)
    try {
      const next = await unwrap(commands.runTrackerSync(project, facts.kind, direction))
      setResult(next)
      if (next.succeeded) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: issueListKey(project) }),
          queryClient.invalidateQueries({ queryKey: ['ready', project] }),
          queryClient.invalidateQueries({ queryKey: ['tracker-beads', project] }),
        ])
      }
    } catch (error) {
      setRunError(errorMessage(error))
    } finally {
      setRunning(false)
    }
  }

  const rawText = result ? result.raw_output : preview?.raw_output ?? ''
  const activeHint = DIRECTIONS.find(item => item.value === direction)?.hint(facts.name) ?? ''

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Content size="form">
        <Dialog.Header>
          <span className="inline-flex items-center gap-2">
            <Icon name="ArrowLeftRight" size="md" />
            Sync with {facts.name}
          </span>
        </Dialog.Header>
        <Dialog.Body>
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-medium text-(--color-fg)">Direction</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Sync direction">
                {DIRECTIONS.map(option => {
                  const selected = direction === option.value
                  return (
                    <Button
                      key={option.value}
                      size="sm"
                      variant={selected ? 'primary' : 'secondary'}
                      role="radio"
                      aria-checked={selected}
                      disabled={running}
                      onClick={() => setDirection(option.value)}
                    >
                      {option.label(facts.name)}
                    </Button>
                  )
                })}
              </div>
              <p className="text-xs text-(--color-fg-muted)">{activeHint}</p>
            </div>

            {previewing && (
              <div role="status" className="flex items-center gap-2 rounded-md border border-(--color-border) bg-(--color-surface) p-3 text-sm text-(--color-fg-muted)">
                <Icon name="Loader2" size="sm" className="animate-spin motion-reduce:animate-none" />
                <span>Running dry-run preview…</span>
              </div>
            )}

            {previewError && (
              <div role="alert" className="flex items-start gap-2 rounded-md border border-(--color-danger)/40 bg-(--color-danger-subtle) p-3 text-sm text-(--color-fg)">
                <Icon name="CircleX" size="sm" className="mt-0.5 shrink-0 text-(--color-danger)" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-medium">Dry-run preview failed</p>
                  <p className="text-xs text-(--color-fg-muted) break-words">{previewError}</p>
                </div>
              </div>
            )}

            {preview && !result && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-(--color-fg)">Command</p>
                  <pre className="overflow-x-auto rounded-md border border-(--color-border) bg-(--color-surface) px-3 py-2 font-mono text-xs text-(--color-fg)">
                    {preview.command_preview}
                  </pre>
                </div>

                {preview.conflicts.length > 0 && (
                  <div role="alert" className="space-y-2 rounded-md border border-(--color-warning)/50 bg-(--color-warning-subtle) p-3 text-sm text-(--color-fg)">
                    <div className="flex items-center gap-2 font-medium">
                      <Icon name="AlertTriangle" size="sm" className="shrink-0 text-(--color-warning)" />
                      <span>
                        {preview.conflicts.length} {preview.conflicts.length === 1 ? 'conflict' : 'conflicts'} detected
                      </span>
                    </div>
                    <ul className="space-y-1 pl-4 text-xs text-(--color-fg) list-disc">
                      {preview.conflicts.map((line, index) => (
                        <li key={index} className="break-words">{line}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {(preview.not_understood.length > 0 || preview.state === 'unknown') && (
                  <div role="alert" className="flex items-start gap-2 rounded-md border border-(--color-warning)/50 bg-(--color-warning-subtle) p-3 text-sm text-(--color-fg)">
                    <Icon name="AlertTriangle" size="sm" className="mt-0.5 shrink-0 text-(--color-warning)" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-medium">
                        {preview.state === 'unknown'
                          ? 'It is unknown whether there are changes to sync'
                          : 'There may be more changes'}
                      </p>
                      <p className="text-xs text-(--color-fg-muted)">
                        {preview.not_understood.length > 0
                          ? 'BeadSpec+ does not know these lines from bd. Read them before you sync.'
                          : 'bd did not say what it would do. Run the command in a terminal before you sync.'}
                      </p>
                      {preview.not_understood.length > 0 && (
                        <ul className="space-y-1 text-xs text-(--color-fg)">
                          {preview.not_understood.map((line, index) => (
                            <li key={index} className="font-mono break-words">{line}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                {preview.state === 'in_sync' && (
                  <div className="flex items-center gap-2 rounded-md border border-(--color-border) bg-(--color-surface) p-3 text-sm text-(--color-fg-muted)">
                    <Icon name="CheckCircle2" size="sm" className="shrink-0 text-(--color-success)" />
                    <span>No changes to sync. Beads and {facts.name} are already in sync.</span>
                  </div>
                )}

                {preview.state === 'changes' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <Badge variant="info">{preview.to_create.length} to create</Badge>
                      <Badge variant="default">{preview.to_update.length} to update</Badge>
                      {preview.conflicts.length > 0 && (
                        <Badge variant="warning">{preview.conflicts.length} conflicts</Badge>
                      )}
                    </div>

                    {preview.to_create.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-(--color-fg)">To create</p>
                        <ul className="space-y-1 rounded-md border border-(--color-border) bg-(--color-surface) p-2 text-xs text-(--color-fg)">
                          {preview.to_create.map((line, index) => (
                            <li key={index} className="font-mono break-words">{line}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {preview.to_update.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-(--color-fg)">To update</p>
                        <ul className="space-y-1 rounded-md border border-(--color-border) bg-(--color-surface) p-2 text-xs text-(--color-fg)">
                          {preview.to_update.map((line, index) => (
                            <li key={index} className="font-mono break-words">{line}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {runError && (
              <div role="alert" className="flex items-start gap-2 rounded-md border border-(--color-danger)/40 bg-(--color-danger-subtle) p-3 text-sm text-(--color-fg)">
                <Icon name="CircleX" size="sm" className="mt-0.5 shrink-0 text-(--color-danger)" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-medium">Sync could not start</p>
                  <p className="text-xs text-(--color-fg-muted) break-words">{runError}</p>
                </div>
              </div>
            )}

            {result && (
              <div
                role={result.succeeded ? 'status' : 'alert'}
                className={result.succeeded
                  ? 'space-y-2 rounded-md border border-(--color-success)/40 bg-(--color-success-subtle) p-3 text-sm text-(--color-fg)'
                  : 'space-y-2 rounded-md border border-(--color-danger)/40 bg-(--color-danger-subtle) p-3 text-sm text-(--color-fg)'}
              >
                <div className="flex items-center gap-2 font-medium">
                  <Icon
                    name={result.succeeded ? 'CheckCircle2' : 'CircleX'}
                    size="sm"
                    className={result.succeeded ? 'shrink-0 text-(--color-success)' : 'shrink-0 text-(--color-danger)'}
                  />
                  <span>{result.succeeded ? 'Sync complete' : 'Sync failed'}</span>
                </div>
                <p className="text-xs text-(--color-fg) break-words">{result.summary}</p>
                <pre className="overflow-x-auto rounded-sm bg-(--color-surface) px-2 py-1 font-mono text-xs text-(--color-fg-muted)">
                  {result.command_preview}
                </pre>
              </div>
            )}

            {rawText && (
              <div className="space-y-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowRaw(prev => !prev)}
                  aria-expanded={showRaw}
                >
                  {showRaw ? 'Hide raw output' : 'Show raw output'}
                </Button>
                {showRaw && (
                  <pre
                    data-testid="tracker-sync-raw-output"
                    className="max-h-48 overflow-auto rounded-md border border-(--color-border) bg-(--color-surface) p-3 font-mono text-xs text-(--color-fg-muted) whitespace-pre-wrap break-words"
                  >
                    {rawText}
                  </pre>
                )}
              </div>
            )}
          </div>
        </Dialog.Body>
        <Dialog.Footer>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={running}>
            {result ? 'Close' : 'Cancel'}
          </Button>
          {!result && (
            <Button
              variant={preview && preview.conflicts.length > 0 ? 'danger' : 'primary'}
              loading={running}
              disabled={previewing || !preview || !!previewError}
              onClick={() => void handleConfirm()}
            >
              {preview && preview.conflicts.length > 0 ? 'Sync anyway' : 'Confirm & sync'}
            </Button>
          )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
