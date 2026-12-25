import { create } from 'zustand'
import { isRecord } from '../lib/isRecord'
import { SESSION_SEARCH_KEY } from '../lib/sessions/key'
import { browserStorage, type StorageLike } from '../lib/storage'

interface SessionSearchSettings {
  /** Off by default. While it is off, nothing is shown and CASS is never called. */
  enabled: boolean
  /** Whether the licence of CASS was shown and confirmed. The search cannot be on without it. */
  licenceSeen: boolean
}

interface SessionSearchStore extends SessionSearchSettings {
  /** Whether the guide is open. */
  wizard: boolean
  setWizard: (open: boolean) => void
  /** Switches the search on, or opens the guide while the licence was not confirmed. */
  turnOn: () => void
  turnOff: () => void
  /** After the licence was read in the guide. */
  acceptLicence: () => void
}

function read(storage: StorageLike | null): SessionSearchSettings {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(SESSION_SEARCH_KEY) ?? '{}')
    const licenceSeen = isRecord(saved) && saved.licenceSeen === true
    return { licenceSeen, enabled: licenceSeen && isRecord(saved) && saved.enabled === true }
  } catch {
    return { enabled: false, licenceSeen: false }
  }
}

/** The search in past sessions. It holds for the computer and not for one project, as the index of CASS does. */
export function createSessionSearchStore(storage: () => StorageLike | null = browserStorage) {
  return create<SessionSearchStore>((set, get) => {
    function save(settings: SessionSearchSettings) {
      set(settings)
      try {
        storage()?.setItem(SESSION_SEARCH_KEY, JSON.stringify(settings))
      } catch { /* The choice still holds until the app closes. */ }
    }
    return {
      ...read(storage()),
      wizard: false,
      setWizard: wizard => set({ wizard }),
      turnOn: () => {
        if (get().licenceSeen) save({ enabled: true, licenceSeen: true })
        else set({ wizard: true })
      },
      turnOff: () => save({ enabled: false, licenceSeen: get().licenceSeen }),
      acceptLicence: () => save({ enabled: true, licenceSeen: true }),
    }
  })
}

export const useSessionSearchStore = createSessionSearchStore()
