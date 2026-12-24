import { createContext, useContext } from 'react'
import type { SessionRow } from '../../../bindings'
import type { CityAction } from './cityActions'

export interface CityControls {
  /** Only a running city on this computer takes orders. */
  canChange: boolean
  /** Asks first where that is needed. Ends when the action is done, or when its question is on screen. */
  act: (action: CityAction) => Promise<void>
  openSession: (session: SessionRow) => void
}

export const ControlsContext = createContext<CityControls | null>(null)

export function useCityControls(): CityControls {
  const value = useContext(ControlsContext)
  if (!value) throw new Error('useCityControls needs a ControlsContext')
  return value
}
