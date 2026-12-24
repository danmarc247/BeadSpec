import { createContext, useContext, useState, ReactNode } from 'react'
import { useStore } from 'zustand'
import { useWorkspaceStore } from '../stores/workspace'
import { createHashStore, useHashSync, type AppHashState, type HashStore } from '../hooks/useHashState'

interface HashStateContextValue {
  store: HashStore
  setState: (patch: Partial<AppHashState>) => void
}

const HashStateContext = createContext<HashStateContextValue>({
  store: createHashStore({}),
  setState: () => {},
})

/** The value of the context never changes: a component follows only the part of the state that it reads. */
export function HashStateProvider({ children }: { children: ReactNode }) {
  const [value] = useState<HashStateContextValue>(() => {
    const store = createHashStore()
    return {
      store,
      setState: patch => {
        // Who asks for a view or a filter wants to see its list, also where a narrow window shows an issue.
        if (patch.view || patch.filters) useWorkspaceStore.getState().showList()
        store.setState(patch)
      },
    }
  })

  return (
    <HashStateContext.Provider value={value}>
      {children}
      <HashSync store={value.store} />
    </HashStateContext.Provider>
  )
}

function HashSync({ store }: { store: HashStore }) {
  useHashSync(store)
  return null
}

/** Changes the view state, without following it. */
export function useSetAppState() {
  return useContext(HashStateContext).setState
}

/** One part of the view state. The component renders again only when that part changes. */
export function useAppStateValue<T>(select: (state: AppHashState) => T): T {
  return useStore(useContext(HashStateContext).store, select)
}

/** The whole view state. Every letter in the search changes it, so prefer the two above. */
export function useAppState() {
  const { store, setState } = useContext(HashStateContext)
  return { state: useStore(store), setState }
}
