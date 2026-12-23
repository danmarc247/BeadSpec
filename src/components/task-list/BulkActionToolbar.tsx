import { useState } from 'react'
import { commands, unwrap } from '../../ipc'
import { useQueryClient } from '@tanstack/react-query'
import { useActiveProject } from '../../hooks/useProject'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { CORE_STATUSES, statusLabel } from '../../lib/status'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/useToast'

interface Props {
  selectedIds: string[]
  onClear: () => void
}

export function BulkActionToolbar({ selectedIds, onClear }: Props) {
  const project = useActiveProject()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [labelInput, setLabelInput] = useState('')
  const [busy, setBusy] = useState(false)

  if (!selectedIds.length) return null

  const bulkStatus = async (status: string) => {
    if (!project) return
    setBusy(true)
    try {
      await Promise.all(selectedIds.map(id =>
        unwrap(commands.changeTaskStatus(project, id, status, false))
      ))
      toast(`Updated ${selectedIds.length} tasks to ${status}`)
      onClear()
    } catch (e) { toast(`Bulk status failed: ${e}`) }
    finally {
      // Some may have been changed even when one failed.
      void invalidateProjectData(queryClient, project)
      setBusy(false)
    }
  }

  const bulkLabel = async () => {
    if (!project || !labelInput.trim()) return
    setBusy(true)
    try {
      await Promise.all(selectedIds.map(id =>
        unwrap(commands.addLabel(project, id, labelInput.trim()))
      ))
      toast(`Added label "${labelInput.trim()}" to ${selectedIds.length} tasks`)
      setLabelInput('')
      onClear()
    } catch (e) { toast(`Bulk label failed: ${e}`) }
    finally {
      // Some may have been changed even when one failed.
      void invalidateProjectData(queryClient, project)
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center gap-2 px-3 py-2 bg-(--color-accent-subtle) border-b border-(--color-accent-border) flex-shrink-0">
      <span className="text-xs text-(--color-accent-text) font-medium">{selectedIds.length} selected</span>
      <div className="w-px h-4 bg-(--color-surface-hi)" />
      <select
        onChange={e => e.target.value && bulkStatus(e.target.value)}
        disabled={busy}
        defaultValue=""
        className="bg-(--color-surface-hi) border border-(--color-border-control) text-xs text-(--color-fg-muted) rounded-md px-2 py-1 outline-none"
      >
        <option value="" disabled>Set status…</option>
        {CORE_STATUSES.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
      </select>
      <div className="flex items-center gap-1">
        <input
          value={labelInput}
          onChange={e => setLabelInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && bulkLabel()}
          placeholder="Add label…"
          className="bg-(--color-surface-hi) border border-(--color-border-control) text-xs text-(--color-fg-muted) rounded-md px-2 py-1 outline-none focus:border-(--color-accent-text) w-28"
        />
        <Button
          variant="secondary"
          size="xs"
          onClick={bulkLabel}
          disabled={!labelInput.trim() || busy}
        >
          Add
        </Button>
      </div>
      <Button
        variant="ghost"
        size="xs"
        onClick={onClear}
        leadingIcon={<Icon name="X" size="sm" className="h-3 w-3" />}
        className="ml-auto"
      >
        Clear
      </Button>
    </div>
  )
}
