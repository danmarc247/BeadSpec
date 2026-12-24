import { createContext, useContext, useEffect, ReactNode } from 'react'
import { useSettings } from './SettingsContext'
import type { AppSettings } from '../stores/settingsStore'

export type Density = AppSettings['density']

const DensityContext = createContext<Density>('default')

export function DensityProvider({ children }: { children: ReactNode }) {
  const { density } = useSettings().settings

  // Sizes for each density are in index.css.
  useEffect(() => { document.documentElement.dataset.density = density }, [density])

  return (
    <DensityContext.Provider value={density}>
      {children}
    </DensityContext.Provider>
  )
}

export function useDensity() {
  return useContext(DensityContext)
}
