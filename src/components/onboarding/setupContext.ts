import { createContext, useContext, type ComponentType } from 'react'
import type { WorkspaceRole } from '../../stores/moduleSettings'

/**
 * One page of the setup. To add one, put it into SETUP_STEPS and let its component render a
 * <StepPage>. The frame around it does the progress bars, Skip and coming back after a restart.
 */
export interface SetupStep {
  /** Saved while the setup is unfinished, so a released id keeps its meaning. */
  id: string
  /** Who gets this page. */
  roles: readonly WorkspaceRole[]
  Component: ComponentType
}

export interface SetupNavigation {
  /** The chosen role, or the usual one before the choice. */
  role: WorkspaceRole
  back: (() => void) | null
  next: () => void
  goTo: (step: string) => void
  /** Closes the setup for good. */
  finish: () => void
}

export const SetupContext = createContext<SetupNavigation | null>(null)

export function useSetup(): SetupNavigation {
  const navigation = useContext(SetupContext)
  if (!navigation) throw new Error('A setup page was rendered outside the setup')
  return navigation
}
