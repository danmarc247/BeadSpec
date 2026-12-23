import { useCallback } from 'react'
import { useAppState } from '../../contexts/HashStateContext'
import { useOpenTask } from '../../hooks/useOpenTask'
import type { NoteItem } from '../../lib/notifications/note'

export function useOpenNoteItem() {
  const { openTask } = useOpenTask()
  const { setState } = useAppState()
  return useCallback((item: NoteItem) => {
    if (item.kind === 'issue') openTask(item.id)
    else setState({ view: 'changes', openspec: { change: item.folder ?? item.id } })
  }, [openTask, setState])
}
