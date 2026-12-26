import { useCallback, useEffect } from 'react'
import { useSettings } from '../../contexts/SettingsContext'
import { useFinishedWork } from '../../hooks/useFinishedWork'
import { useActiveProject, useHasBeads, useProjectStore } from '../../hooks/useProject'
import { deliver, withdrawMessage, type FinishedNews } from '../../lib/notifications/finishedMessages'
import { useOpenNoteItem } from './useOpenNoteItem'
import { useHasPlans } from './useHasPlans'

/** Tells about finished issues and plans while Live Mode is on. Mount once. */
export function FinishedWorkNotifier() {
  const project = useActiveProject()
  const { enabled, issues, plans } = useSettings().settings.notificationPrefs
  const openItem = useOpenNoteItem()

  const onNews = useCallback((news: FinishedNews) => {
    if (!enabled) return
    const items = news.items.filter(item => (item.kind === 'issue' ? issues : plans))
    if (items.length === 0) return
    const stillOpen = useProjectStore.getState().activeProject === news.project
    deliver({ ...news, items }, stillOpen, openItem)
  }, [enabled, issues, plans, openItem])

  useFinishedWork({ project, hasBeads: useHasBeads(), hasPlans: useHasPlans(), watchPlans: enabled && plans, onNews })
  useEffect(() => withdrawMessage, [project])
  return null
}
