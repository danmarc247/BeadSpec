import { useEffect, useState, useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { importChangeToBeads } from '../../ipc'
import { useActiveProject } from '../../hooks/useProject'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { useOpenTask } from '../../hooks/useOpenTask'
import type { CommandOutput } from '../../bindings'
import { IconButton } from '../ui/IconButton'
import type { Task } from '../../bindings'
import { Dialog } from '../ui/Dialog'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

interface ImportModalProps {
  changeName: string
  changeSlug: string
  onClose: () => void
  allTasks: Task[]
}

type ModalState =
  | { phase: 'running' }
  | { phase: 'success'; output: CommandOutput }
  | { phase: 'error'; output: CommandOutput }

export function ImportModal({ changeName, changeSlug, onClose, allTasks }: ImportModalProps) {
  const project = useActiveProject()
  const queryClient = useQueryClient()
  const { openTask } = useOpenTask()
  const [modalState, setModalState] = useState<ModalState>({ phase: 'running' })

  const runImport = useCallback(async () => {
    if (!project) {
      setModalState({ phase: 'error', output: { stdout: '', stderr: 'Open a Beads project first.', exit_code: -1 } })
      return
    }
    setModalState({ phase: 'running' })
    try {
      const output = await importChangeToBeads(project, changeName)
      if (output.exit_code === 0) {
        await Promise.all([
          invalidateProjectData(queryClient, project),
          queryClient.invalidateQueries({ queryKey: ['openspec-beads-progress', project, changeSlug] }),
        ])
        setModalState({ phase: 'success', output })
      } else {
        setModalState({ phase: 'error', output })
      }
    } catch (err) {
      const msg = typeof err === 'string' ? err : String(err)
      setModalState({
        phase: 'error',
        output: { stdout: '', stderr: msg, exit_code: -1 },
      })
    }
  }, [project, changeName, changeSlug, queryClient])

  useEffect(() => {
    runImport()
  }, [runImport])

  // Find the newly-created epic after import (match on slug, not the dir name)
  const epic = allTasks.find(
    t =>
      t.task_type === 'epic' &&
      t.labels.some(l => l === `openspec:${changeSlug}`)
  )

  function goToEpic() {
    if (epic) {
      openTask(epic.id)
    }
    onClose()
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Content className="max-w-lg p-0">
        {/* Header */}
        <Dialog.Header className="flex items-center justify-between text-sm">
          <span>
            Import <span className="font-mono text-(--color-accent-text)">{changeName}</span> to Beads
          </span>
          {modalState.phase !== 'running' && (
            <IconButton
              label="Close"
              onClick={onClose}
              className="text-(--color-fg-subtle) hover:text-(--color-fg-muted) transition-colors"
            >
              <Icon name="X" size="sm" />
            </IconButton>
          )}
        </Dialog.Header>

        {/* Body */}
        <Dialog.Body className="px-5 py-5">
          {modalState.phase === 'running' && (
            <div className="flex flex-col items-center gap-4 py-8">
              <span className="w-8 h-8 rounded-full border-2 border-(--color-accent) border-t-transparent animate-spin block" />
              <p className="text-sm text-(--color-fg-muted)">Creating Beads issues…</p>
            </div>
          )}

          {modalState.phase === 'success' && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2 text-(--color-success-fg)">
                <Icon name="CircleCheck" size="lg" className="flex-shrink-0" />
                <span className="text-sm font-medium">Import complete</span>
              </div>
              {modalState.output.stdout && (
                <pre className="text-xs font-mono text-(--color-fg-muted) bg-(--color-bg) border border-(--color-border) rounded-lg p-3 max-h-48 overflow-y-auto whitespace-pre-wrap leading-5">
                  {modalState.output.stdout}
                </pre>
              )}
              <div className="flex items-center gap-2 justify-end mt-1">
                {epic && (
                  <Button
                    variant="primary"
                    size="xs"
                    onClick={goToEpic}
                  >
                    View epic
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={onClose}
                >
                  Close
                </Button>
              </div>
            </div>
          )}

          {modalState.phase === 'error' && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2 text-(--color-danger-fg)">
                <Icon name="CircleX" size="lg" className="flex-shrink-0" />
                <span className="text-sm font-medium">Import failed (exit {modalState.output.exit_code})</span>
              </div>
              {(modalState.output.stderr || modalState.output.stdout) && (
                <pre className="text-xs font-mono text-(--color-danger-fg) bg-(--color-danger-subtle) border border-(--color-danger)/40 rounded-lg p-3 max-h-48 overflow-y-auto whitespace-pre-wrap leading-5">
                  {[modalState.output.stderr, modalState.output.stdout].filter(Boolean).join('\n').trim()}
                </pre>
              )}
              <div className="flex items-center gap-2 justify-end mt-1">
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={runImport}
                >
                  Retry
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={onClose}
                >
                  Close
                </Button>
              </div>
            </div>
          )}
        </Dialog.Body>
      </Dialog.Content>
    </Dialog.Root>
  )
}
