import { createJSONStorage, type StateStorage } from 'zustand/middleware'

/** Local storage for unsaved text. If it is full or blocked, drafts last until the app closes, and typing goes on. */
const localDrafts: StateStorage = {
  getItem: name => attempt(() => localStorage.getItem(name)) ?? null,
  setItem: (name, value) => { attempt(() => localStorage.setItem(name, value)) },
  removeItem: name => { attempt(() => localStorage.removeItem(name)) },
}

function attempt<T>(action: () => T): T | undefined {
  try {
    return action()
  } catch (error) {
    console.warn('[BeadSpec+] draft storage is not available:', error)
    return undefined
  }
}

export const draftStorage = <T>() => createJSONStorage<T>(() => localDrafts)
