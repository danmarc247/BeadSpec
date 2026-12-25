import { useEffect, useRef, useState } from 'react'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useSettings } from '../../contexts/SettingsContext'
import { useNeedsYou } from '../../hooks/useNeedsYou'
import { useActiveProject } from '../../hooks/useProject'
import { cn } from '../../lib/cn'
import { formatRelative } from '../../lib/format/date'
import { describeItem, describeToolNote, detailOf, headlineOf, isToolNote, totalOf, type AnyNote, type Note, type NoteItem, type ToolNote } from '../../lib/notifications/note'
import { useLiveModeStore } from '../../stores/liveModeStore'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { unreadCount, useNotificationStore } from '../../stores/notificationStore'
import { openSettingsDialog, openSettingsPage } from '../settings/SettingsDialog'
import { onDemand } from '../onDemand'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Popover } from '../ui/Popover'
import { withdrawMessage } from './finishedMessages'
import { useHasPlans } from './useHasPlans'
import { useOpenNoteItem } from './useOpenNoteItem'

const NO_NOTES: AnyNote[] = []
const HelpLink = onDemand(async () => (await import('../help/HelpLink')).HelpLink)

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

function NotificationPanel({ project, notes, waiting, onClose }: { project: string; notes: AnyNote[]; waiting: number; onClose: () => void }) {
  const clear = useNotificationStore(s => s.clear)
  const markRead = useNotificationStore(s => s.markRead)
  const content = useRef<HTMLDivElement>(null)
  const openItem = useOpenNoteItem()
  const setState = useSetAppState()

  const openAndClose = (item: NoteItem) => {
    openItem(item)
    onClose()
  }

  return (
    <Popover.Content
      ref={content}
      align="end"
      collisionPadding={8}
      aria-label="Notifications"
      // The first button explains itself on focus, and Escape would close that instead of the list.
      onOpenAutoFocus={event => { event.preventDefault(); content.current?.focus() }}
      className="flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-96 max-w-[calc(100vw-1rem)] flex-col"
    >
      <div className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-(--color-border) px-4 py-2.5">
        <div className="flex items-center gap-1">
          <h2 className="text-sm font-semibold text-(--color-fg)">Notifications</h2>
          <HelpLink topic="beadspec.notifications" />
        </div>
        {notes.length > 0 && (
          <div className="flex items-center gap-1">
            {unreadCount(notes) > 0 && (
              <Button variant="ghost" size="xs" onClick={() => { markRead(project); content.current?.focus() }}>Mark all as read</Button>
            )}
            {/* The button goes away with the list, so the focus moves to the panel. */}
            <Button variant="ghost" size="xs" onClick={() => { clear(project); content.current?.focus() }}>Clear</Button>
          </div>
        )}
      </div>
      {waiting > 0 && (
        <div className="flex flex-shrink-0 items-center gap-3 border-b border-(--color-border) px-4 py-2.5">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-(--color-warning)" />
          <p className="min-w-0 flex-1 text-sm text-(--color-fg)">{waiting === 1 ? '1 item waits' : `${waiting} items wait`} for you</p>
          <Button size="xs" onClick={() => { setState({ view: 'needs-you' }); onClose() }}>Open Needs you</Button>
        </div>
      )}
      <PausedNotice />
      {notes.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <p className="text-sm text-(--color-fg)">Nothing new</p>
          <p className="mt-1 text-xs text-(--color-fg-muted)">Work that others or agents finish while Live is on is listed here.</p>
        </div>
      ) : (
        <ul className="min-h-0 flex-1 divide-y divide-(--color-border) overflow-y-auto">
          {notes.map(note => isToolNote(note)
            ? <ToolNoteRow key={note.id} note={note} onOpen={() => { onClose(); openSettingsPage('tools') }} />
            : <NoteRow key={note.id} note={note} onOpen={openAndClose} />)}
        </ul>
      )}
    </Popover.Content>
  )
}

/** Says why nothing arrives, with the button that changes it. */
function PausedNotice() {
  const live = useLiveModeStore(s => s.enabled)
  const setLive = useLiveModeStore(s => s.setEnabled)
  const { enabled } = useSettings().settings.notificationPrefs
  if (live && enabled) return null
  return (
    <div className="flex flex-shrink-0 items-center gap-3 border-b border-(--color-border) bg-(--color-surface-active) px-4 py-2.5">
      <p className="min-w-0 flex-1 text-xs text-(--color-fg)">
        {enabled ? 'Live is off, so nothing about finished work arrives.' : 'Notifications are switched off in Settings.'}
      </p>
      {enabled
        ? <Button size="xs" onClick={() => setLive(true)}>Turn on Live</Button>
        : <Button size="xs" onClick={openSettingsDialog}>Open Settings</Button>}
    </div>
  )
}

const ROW_CLASS = 'block h-auto w-full whitespace-normal rounded-none border-0 px-4 py-2.5 text-left font-normal focus-visible:ring-inset'

function NoteRow({ note, onOpen }: { note: Note; onOpen: (item: NoteItem) => void }) {
  const hasPlans = useHasPlans()
  const isExpanded = useNotificationStore(s => s.expandedId === note.id)
  const setExpanded = useNotificationStore(s => s.setExpanded)
  const row = useRef<HTMLLIElement>(null)
  const [openedExpanded] = useState(isExpanded)
  const total = totalOf(note)
  const isGroup = total > 1
  const canOpen = (item: NoteItem) => item.kind === 'issue' || hasPlans
  const rest = total - note.items.length

  useEffect(() => {
    if (openedExpanded) row.current?.scrollIntoView({ block: 'nearest' })
  }, [openedExpanded])

  const text = (
    <>
      <span className="flex items-start gap-2">
        <span className="min-w-0 flex-1 break-words text-sm font-medium text-(--color-fg)">
          {headlineOf(note)}
          {!note.read && <span className="sr-only"> (new)</span>}
        </span>
        {!note.read && <span aria-hidden className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-(--color-accent)" />}
        {isGroup && (
          <Icon
            name="ChevronDown"
            size="sm"
            className={cn('mt-0.5 flex-shrink-0 text-(--color-fg-subtle) transition-transform motion-reduce:transition-none', isExpanded && 'rotate-180')}
          />
        )}
      </span>
      <span className="mt-0.5 block break-words text-xs text-(--color-fg-muted)">{detailOf(note)}</span>
      <span className="mt-0.5 block text-xs text-(--color-fg-subtle)">{formatRelative(note.at)}</span>
    </>
  )

  return (
    <li ref={row}>
      {isGroup ? (
        <Button variant="ghost" className={ROW_CLASS} aria-expanded={isExpanded} onClick={() => setExpanded(isExpanded ? null : note.id)}>{text}</Button>
      ) : canOpen(note.items[0]) ? (
        <Button variant="ghost" className={ROW_CLASS} onClick={() => onOpen(note.items[0])}>{text}</Button>
      ) : (
        <div className="px-4 py-2.5">{text}</div>
      )}
      {isGroup && isExpanded && (
        <ul aria-label={headlineOf(note)} className="pb-2">
          {note.items.map(item => (
            <li key={`${item.kind}:${item.id}:${item.how}`}>
              {canOpen(item) ? (
                <Button variant="ghost" className={cn(ROW_CLASS, 'py-1.5 pl-7')} onClick={() => onOpen(item)}><ItemText item={item} /></Button>
              ) : (
                <div className="py-1.5 pl-7 pr-4"><ItemText item={item} /></div>
              )}
            </li>
          ))}
          {rest > 0 && <li className="py-1.5 pl-7 pr-4 text-xs text-(--color-fg-subtle)">and {rest.toLocaleString('en-GB')} more</li>}
        </ul>
      )}
    </li>
  )
}

function ToolNoteRow({ note, onOpen }: { note: ToolNote; onOpen: () => void }) {
  const { headline, detail } = describeToolNote(note)
  return (
    <li>
      <Button variant="ghost" className={ROW_CLASS} onClick={onOpen}>
        <span className="flex items-start gap-2">
          <span className="min-w-0 flex-1 break-words text-sm font-medium text-(--color-fg)">
            {headline}
            {!note.read && <span className="sr-only"> (new)</span>}
          </span>
          {!note.read && <span aria-hidden className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-(--color-accent)" />}
        </span>
        <span className="mt-0.5 block break-words text-xs text-(--color-fg-muted)">{detail}</span>
        <span className="mt-0.5 block text-xs text-(--color-fg-subtle)">{formatRelative(note.at)}</span>
      </Button>
    </li>
  )
}

function ItemText({ item }: { item: NoteItem }) {
  return (
    <>
      <span className="block break-words text-sm text-(--color-fg)">{item.title}</span>
      <span className="block break-words text-xs text-(--color-fg-muted)">{describeItem(item)}</span>
    </>
  )
}
