import { createContext, useContext } from 'react'
import type { CitySummary, GasCityContext } from '../../../bindings'

/**
 * What the user allowed while this view is open. Reading a city that is not
 * running starts database servers: the city's own, or also one per rig.
 */
export type Consent = 'none' | 'city' | 'all'

export interface CityContextValue {
  city: CitySummary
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

export function covers(consent: Consent, needed: Consent): boolean {
  const order: Consent[] = ['none', 'city', 'all']
  return order.indexOf(consent) >= order.indexOf(needed)
}
