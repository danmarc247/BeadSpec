import { createNote, detailOf, headlineOf, isToolNote, mergeNotes, totalOf, type Note, type NoteItem } from '../../lib/notifications/note'
import type { FinishedItem } from '../../lib/notifications/tracker'
import { useNotificationStore } from '../../stores/notificationStore'
import { useToastStore } from '../ui/useToast'

export interface FinishedNews {
  project: string
  at: number
  items: FinishedItem[]
  donePlans: string[]
  /** The news piled up while the window was hidden or the project could not be read. */
  away: boolean
}

export const MESSAGE_KEY = 'finished-work'
/** Long enough to read two lines and reach the button. Hover and focus stop the clock. */
export const MESSAGE_MS = 12_000
/** News joins the message on screen for this long; after that it gets a new one. */
export const MERGE_WINDOW_MS = 60_000

interface Shown { project: string; noteId: string; toastId: string; since: number }
let shown: Shown | null = null
let created = 0

const messageOnScreen = () =>
  shown && useToastStore.getState().toasts.some(toast => toast.id === shown!.toastId && !toast.dismissing) ? shown : null

/**
 * Adds news to the history and shows it in the app. This is the one place that delivers
 * messages: optional system notifications can start from the same `Note`.
 */
export function deliver(news: FinishedNews, onScreen: boolean, openItem: (item: NoteItem) => void) {
  const { notes, put } = useNotificationStore.getState()
  const current = messageOnScreen()
  const old = current && current.project === news.project && news.at - current.since < MERGE_WINDOW_MS
    ? notes[news.project]?.find((note): note is Note => !isToolNote(note) && note.id === current.noteId)
    : undefined
  const added = createNote({ id: `${news.at}-${++created}`, ...news })
  const note: Note = old ? mergeNotes(old, added) : added
  put(news.project, note)
  if (!onScreen) return

  const open = () => {
    const store = useNotificationStore.getState()
    if (totalOf(note) > 1) return store.setPanelOpen(true, note.id)
    store.markRead(news.project, note.id)
    openItem(note.items[0])
  }
  const toastId = useToastStore.getState().add({
    key: MESSAGE_KEY,
    done: true,
    message: headlineOf(note),
    detail: detailOf(note),
    duration: MESSAGE_MS,
    action: { label: totalOf(note) > 1 ? 'Open list' : 'Open', onClick: open },
  })
  shown = { project: news.project, noteId: note.id, toastId, since: old && current ? current.since : news.at }
}

/** The message belongs to one project: "Open" must not look for it in another. */
export function withdrawMessage() {
  const current = messageOnScreen()
  if (current) useToastStore.getState().remove(current.toastId)
  shown = null
}
