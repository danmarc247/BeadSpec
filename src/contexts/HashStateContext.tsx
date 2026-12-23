import { createContext, useContext, ReactNode } from 'react'
import { AppHashState, useHashState } from '../hooks/useHashState'

interface HashStateContextValue {
  state: AppHashState
  setState: (patch: Partial<AppHashState>) => void
}

const HashStateContext = createContext<HashStateContextValue>({
  state: {},
  setState: () => {},
})

export function HashStateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useHashState()

  return (
    <HashStateContext.Provider value={{ state, setState }}>
      {children}
    </HashStateContext.Provider>
  )
}

export function useAppState() {
  return useContext(HashStateContext)
}
