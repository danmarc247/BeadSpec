import { createContext, useContext, useEffect, ReactNode } from 'react'
import { useSettings } from './SettingsContext'
import type { AppSettings } from '../stores/settingsStore'

export type Density = AppSettings['density']

const DensityContext = createContext<{
  density: Density
  setDensity: (d: Density) => void
}>({ density: 'default', setDensity: () => {} })

export function DensityProvider({ children }: { children: ReactNode }) {
  const { settings, updateSettings } = useSettings()
  const density = settings.density

  // Sizes for each density are in index.css.
  useEffect(() => { document.documentElement.dataset.density = density }, [density])

  return (
    <DensityContext.Provider value={{ density, setDensity: (d) => updateSettings({ density: d }) }}>
      {children}
    </DensityContext.Provider>
  )
}

export function useDensity() {
  return useContext(DensityContext)
}
