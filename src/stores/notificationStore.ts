import { create } from 'zustand'
import { isToolNote, type AnyNote, type Note, type NoteItem, type ToolNote } from '../lib/notifications/note'
import { isRecord } from '../lib/isRecord'
import { browserStorage, type StorageLike } from '../lib/storage'

export const NOTIFICATION_STORAGE_KEY = 'beadspec:notifications'
export const MAX_NOTES = 50
export const MAX_PROJECTS = 10
/** Items over all messages of one project. The oldest messages go first. */
const MAX_ITEMS = 200

type NotesByProject = Record<string, AnyNote[]>

interface NotificationState {
  /** Messages by project path, newest first. */
  notes: NotesByProject
  /** Whether the list under the bell is open, and which message shows its items. */
  panelOpen: boolean
  expandedId: string | null
  /** Adds a message, or replaces the one with the same id. */
  put: (project: string, note: AnyNote) => void
  /** Marks one message, or all of them, as read. */
  markRead: (project: string, id?: string) => void
  clear: (project: string) => void
  setPanelOpen: (open: boolean, expandedId?: string | null) => void
  setExpanded: (id: string | null) => void
}

export const unreadCount = (notes: AnyNote[] | undefined) => (notes ?? []).filter(note => !note.read).length

const isItem = (value: unknown): value is NoteItem =>
  isRecord(value) && (value.kind === 'issue' || value.kind === 'plan') && (value.how === 'finished' || value.how === 'closed') &&
  typeof value.id === 'string' && typeof value.title === 'string' && [value.by, value.folder].every(text => text === undefined || typeof text === 'string')

const isNote = (value: unknown): value is Note =>
  isRecord(value) && typeof value.id === 'string' && Number.isFinite(value.at) &&
  typeof value.read === 'boolean' && typeof value.away === 'boolean' && typeof value.scopeDone === 'boolean' &&
  [value.issues, value.plansFinished, value.plansClosed].every(Number.isInteger) &&
  (value.scope === null || (isRecord(value.scope) && typeof value.scope.slug === 'string' && typeof value.scope.title === 'string')) &&
  Array.isArray(value.items) && value.items.length > 0 && value.items.every(isItem) &&
  Number(value.issues) + Number(value.plansFinished) + Number(value.plansClosed) >= value.items.length

const isAnyToolNote = (value: unknown): value is ToolNote =>
  isRecord(value) && typeof value.id === 'string' && Number.isFinite(value.at) && typeof value.read === 'boolean' && typeof value.place === 'string' &&
  Array.isArray(value.tools) && value.tools.length > 0 &&
  value.tools.every(tool => isRecord(tool) && [tool.id, tool.name, tool.version].every(text => typeof text === 'string'))

const isAnyNote = (value: unknown): value is AnyNote => isNote(value) || isAnyToolNote(value)

function read(storage: StorageLike | null): NotesByProject {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(NOTIFICATION_STORAGE_KEY) ?? '{}')
    if (!isRecord(stored)) return {}
    return Object.fromEntries(Object.entries(stored).flatMap(([project, notes]) => {
      const valid = Array.isArray(notes) ? trim(notes.filter(isAnyNote)) : []
      return valid.length > 0 ? [[project, valid]] : []
    }))
  } catch {
    return {}
  }
}

function trim(notes: AnyNote[]): AnyNote[] {
  let items = 0
  return notes.slice(0, MAX_NOTES).filter(note => (items += isToolNote(note) ? 1 : note.items.length) <= MAX_ITEMS)
}

export function createNotificationStore(storage: StorageLike | null) {
  return create<NotificationState>((set, get) => {
    const save = (notes: NotesByProject) => {
      set({ notes })
      try {
        storage?.setItem(NOTIFICATION_STORAGE_KEY, JSON.stringify(notes))
      } catch {
        // Storage is full or blocked. The history still works until the app closes.
      }
    }
    return {
      notes: read(storage),
      panelOpen: false,
      expandedId: null,
      put: (project, note) => {
        const { [project]: old = [], ...others } = get().notes
        // The project used last is at the end, so the first one is the longest unused.
        const kept = Object.entries(others).slice(-(MAX_PROJECTS - 1))
        save(Object.fromEntries([...kept, [project, trim([note, ...old.filter(entry => entry.id !== note.id)])]]))
      },
      markRead: (project, id) => {
        const notes = get().notes[project]
        if (!notes?.some(note => !note.read && (id === undefined || note.id === id))) return
        save({ ...get().notes, [project]: notes.map(note => (id === undefined || note.id === id ? { ...note, read: true } : note)) })
      },
      clear: project => {
        const { [project]: _cleared, ...others } = get().notes
        save(others)
        set({ expandedId: null })
      },
      setPanelOpen: (panelOpen, expandedId = null) => set({ panelOpen, expandedId }),
      setExpanded: expandedId => set({ expandedId }),
    }
  })
}

export const useNotificationStore = createNotificationStore(browserStorage())
