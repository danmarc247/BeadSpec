import { getStore } from '../lib/storeCache'
import { isWebCompanionBrowser } from '../lib/ipcTransport'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { draftStorage } from '../lib/draftStorage'
import { useHelpStore } from './help'
import { MODULE_SETTINGS_STORAGE_KEY, type WorkspaceRole } from './moduleSettings'

interface OnboardingState {
  open: boolean
  /** Whether it opened by itself. Then a key pressed by accident must not end it. */
  unasked: boolean
  /** Whether the setup was ever shown. */
  started: boolean
  /** Id of the step it stopped at. */
  step: string | null
  role: WorkspaceRole | null
  finished: boolean
  skipped: boolean
}

/** No paths, addresses or keys: only where the user stopped. */
export const useOnboarding = create<OnboardingState>()(persist(
  (): OnboardingState => ({ open: false, unasked: false, started: false, step: null, role: null, finished: false, skipped: false }),
  {
    name: 'beadspec:onboarding',
    version: 1,
    storage: draftStorage(),
    partialize: ({ started, step, role, finished, skipped }) => ({ started, step, role, finished, skipped }),
  },
))

/** Opens at the step where it stopped, or from the start when it was finished. */
export function openSetup() {
  // First: help about a view does not cover the setup, and would take the focus from its heading.
  useHelpStore.setState({ open: false })
  useOnboarding.setState(({ finished, step }) => ({ open: true, unasked: false, started: true, step: finished ? null : step }))
}

export const goToStep = (step: string) => useOnboarding.setState({ step })
export const rememberRole = (role: WorkspaceRole) => useOnboarding.setState({ role })

/** Close without finishing. It goes on at the same step when it is opened again. */
export const leaveSetup = () => useOnboarding.setState(({ finished }) => ({ open: false, skipped: !finished }))
export const finishSetup = () => useOnboarding.setState({ open: false, step: null, finished: true, skipped: false })

function hasModuleSettings(): boolean {
  try {
    return localStorage.getItem(MODULE_SETTINGS_STORAGE_KEY) !== null
  } catch {
    return false
  }
}

/** Whether BeadSpec+ was used on this computer before. When that cannot be read, nobody is forced through a setup. */
async function wasUsedBefore(): Promise<boolean> {
  if (hasModuleSettings()) return true
  try {
    const store = await getStore('app.json')
    const values = await Promise.all(['last-active-project', 'saved-projects', 'ssh-projects'].map(key => store.get(key)))
    return values.some(value => value !== undefined)
  } catch {
    return true
  }
}

/** Call once when the app starts: opens the setup for new people, and goes on with one that was interrupted. */
export async function offerSetup() {
  // The Web View only reads, so there is nothing to set up from there.
  if (isWebCompanionBrowser()) return
  const { started, finished, skipped } = useOnboarding.getState()
  if (started ? finished || skipped : await wasUsedBefore()) return
  openSetup()
  useOnboarding.setState({ unasked: true })
}
