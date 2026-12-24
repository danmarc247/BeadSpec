import { create } from 'zustand'

export interface Toast {
  id: string
  message: string
  /** A second, quieter line. */
  detail?: string
  /** Marks news about finished work. Other messages have no icon. */
  done?: boolean
  undoFn?: () => void
  action?: { label: string; onClick: () => void }
  /** The entry of the change history, or of the saved actions, that `undoFn` takes back. */
  undoes?: number | string
  duration?: number
  /** A message with the same key takes the place of the one on screen. */
  key?: string
  dismissing?: boolean
}

interface ToastStore {
  toasts: Toast[]
  /** Returns the id, which stays the same when a message with this key is replaced. */
  add: (t: Omit<Toast, 'id' | 'dismissing'>) => string
  remove: (id: string) => void
  /** Stops the clock while someone reads or uses the message. */
  hold: (id: string) => void
  release: (id: string) => void
}

export const TOAST_EXIT_MS = 150
const DEFAULT_DURATION = 5000
const expiryTimers = new Map<string, ReturnType<typeof setTimeout>>()
const toastRemovalTimers = new Map<string, ReturnType<typeof setTimeout>>()
const held = new Set<string>()

let _counter = 0
export const useToastStore = create<ToastStore>((set, get) => {
  const stopClock = (id: string) => {
    clearTimeout(expiryTimers.get(id))
    expiryTimers.delete(id)
  }
  const startClock = (id: string) => {
    stopClock(id)
    const toast = get().toasts.find(x => x.id === id)
    if (!toast || toast.dismissing || held.has(id)) return
    expiryTimers.set(id, setTimeout(() => get().remove(id), toast.duration ?? DEFAULT_DURATION))
  }

  return {
    toasts: [],
    add: (t) => {
      const shown = t.key ? get().toasts.find(x => x.key === t.key && !x.dismissing) : undefined
      const id = shown?.id ?? `toast-${++_counter}`
      const toast = { ...t, id }
      set(s => ({ toasts: shown ? s.toasts.map(x => x.id === id ? toast : x) : [...s.toasts, toast] }))
      startClock(id)
      return id
    },
    remove: (id) => {
      stopClock(id)
      held.delete(id)
      set(s => ({
        toasts: s.toasts.map(x => x.id === id ? { ...x, dismissing: true } : x),
      }))
      if (toastRemovalTimers.has(id)) return
      const timer = setTimeout(() => {
        toastRemovalTimers.delete(id)
        set(s => ({ toasts: s.toasts.filter(x => x.id !== id) }))
      }, TOAST_EXIT_MS)
      toastRemovalTimers.set(id, timer)
    },
    hold: (id) => {
      held.add(id)
      stopClock(id)
    },
    release: (id) => {
      if (held.delete(id)) startClock(id)
    },
  }
})

/** Take away the messages that offer to undo this change, once it is undone some other way. */
export function dismissUndoOf(entryId: number | string) {
  const { toasts, remove } = useToastStore.getState()
  for (const toast of toasts) if (toast.undoes === entryId) remove(toast.id)
}

const TOAST = {
  toast: (message: string, opts?: Pick<Toast, 'undoFn' | 'undoes' | 'duration' | 'action'>) => useToastStore.getState().add({ message, ...opts }),
  dismiss: (id: string) => useToastStore.getState().remove(id),
}

/** Shows messages, without following the ones on screen. */
export function useToast() {
  return TOAST
}
