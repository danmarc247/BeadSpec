import { useEffect } from 'react'
import { useSettings } from '../../contexts/SettingsContext'
import { useNeedsYou } from '../../hooks/useNeedsYou'
import { useActiveProject } from '../../hooks/useProject'
import type { AnyNote } from '../../lib/notifications/note'
import { useLiveModeStore } from '../../stores/liveModeStore'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { unreadCount, useNotificationStore } from '../../stores/notificationStore'
import { onDemand } from '../onDemand'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Popover } from '../ui/Popover'
import { withdrawMessage } from '../../lib/notifications/finishedMessages'

const NO_NOTES: AnyNote[] = []
const NotificationPanel = onDemand(async () => (await import('./NotificationPanel')).NotificationPanel)

/** The bell in the top bar and the list of finished work and new tool versions under it. */
export function NotificationBell() {
  const isNeedsYouHidden = useModuleSettingsStore(s => s.hidden.includes('view.needs-you'))
  return isNeedsYouHidden ? <BellWithWaiting /> : <Bell waiting={0} />
}

/** Takes over the count of the tab Needs you while that is switched off. */
function BellWithWaiting() {
  return <Bell waiting={useNeedsYou().items.length} />
}

function Bell({ waiting }: { waiting: number }) {
  const project = useActiveProject()
  const live = useLiveModeStore(s => s.enabled)
  const { enabled } = useSettings().settings.notificationPrefs
  const notes = useNotificationStore(s => (project ? s.notes[project] : undefined)) ?? NO_NOTES
  const open = useNotificationStore(s => s.panelOpen)
  const setPanelOpen = useNotificationStore(s => s.setPanelOpen)
  const markRead = useNotificationStore(s => s.markRead)
  const unread = unreadCount(notes)
  const isActive = live && enabled

  useEffect(() => {
    if (open) withdrawMessage()
  }, [open])
  // The list is about one project, so it does not stay open for the next one.
  useEffect(() => () => setPanelOpen(false), [project, setPanelOpen])

  if (!project) return null

  const change = (next: boolean) => {
    setPanelOpen(next)
    // New messages keep their mark while the list is open.
    if (!next) markRead(project)
  }

  return (
    <Popover.Root open={open} onOpenChange={change}>
      <Popover.Trigger asChild>
        <IconButton
          data-tour="notifications"
          label={['Notifications', !enabled ? 'off' : !live && 'off while Live is off', unread > 0 && `${unread} new`, waiting > 0 && `${waiting} ${waiting === 1 ? 'item needs' : 'items need'} you`].filter(Boolean).join(', ')}
          className="relative"
        >
          <Icon name={isActive ? 'Bell' : 'BellOff'} size="md" />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-(--color-accent) px-1 text-2xs font-medium leading-none tabular-nums text-(--color-accent-fg)"
            >
              {unread}
            </span>
          )}
          {waiting > 0 && <span aria-hidden className="absolute bottom-0.5 left-0.5 size-2 rounded-full bg-(--color-warning)" />}
        </IconButton>
      </Popover.Trigger>
      {open && <NotificationPanel project={project} notes={notes} waiting={waiting} onClose={() => change(false)} />}
    </Popover.Root>
  )
}
