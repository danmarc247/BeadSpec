import { createContext, useContext } from 'react'
import type { CitySummary, GasCityContext, GcInstall } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import type { CliPlace } from '../../cli/form'

/**
 * What the user allowed while this view is open. Reading a city that is not
 * running starts database servers: the city's own, or also one per rig.
 */
export type Consent = 'none' | 'city' | 'all'

export interface CityContextValue {
  city: CitySummary
  gc: GcInstall
  dashboardUrl: string | null
  project: GasCityContext | null
  consent: Consent
  allow: (consent: Consent) => void
  openTab: (tab: string) => void
}

export const CityContext = createContext<CityContextValue | null>(null)

export function useCity(): CityContextValue {
  const value = useContext(CityContext)
  if (!value) throw new Error('useCity needs a CityContext')
  return value
}

/** Where the commands of this city run. */
export function useCityPlace(): CliPlace {
  const { city } = useCity()
  return { projectPath: useActiveProject(), cityPath: city.path }
}

/** Without gc, only a city that answers through its API shows more than its files. */
export function needsMissingGc(city: CitySummary, gc: GcInstall): boolean {
  return !gc.found && !['running', 'starting', 'missing'].includes(city.state)
}

export function covers(consent: Consent, needed: Consent): boolean {
  const order: Consent[] = ['none', 'city', 'all']
  return order.indexOf(consent) >= order.indexOf(needed)
}
