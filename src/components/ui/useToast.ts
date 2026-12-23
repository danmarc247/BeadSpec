import { create } from 'zustand'

export interface Toast {
  id: string
  message: string
  undoFn?: () => void
  /** For a step that is not an undo, such as opening something again. Say what it does. */
  action?: { label: string; run: () => void }
  /** The entry of the change history that `undoFn` takes back. */
  undoes?: number
  duration?: number
  dismissing?: boolean
}

interface ToastStore {
  toasts: Toast[]
  add: (t: Omit<Toast, 'id'>) => string
  remove: (id: string) => void
}

export const TOAST_EXIT_MS = 150
const toastRemovalTimers = new Map<string, ReturnType<typeof setTimeout>>()

let _counter = 0
export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  add: (t) => {
    const id = `toast-${++_counter}`
    set(s => ({ toasts: [...s.toasts, { ...t, id }] }))
    const duration = t.duration ?? 5000
    setTimeout(() => useToastStore.getState().remove(id), duration)
    return id
  },
  remove: (id) => {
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
}))

/** Take away the messages that offer to undo this change, once it is undone some other way. */
export function dismissUndoOf(entryId: number) {
  const { toasts, remove } = useToastStore.getState()
  for (const toast of toasts) if (toast.undoes === entryId) remove(toast.id)
}

export function useToast() {
  const { add, remove } = useToastStore()
  return {
    toast: (message: string, opts?: Pick<Toast, 'undoFn' | 'undoes' | 'action' | 'duration'>) =>
      add({ message, ...opts }),
    dismiss: remove,
  }
}
