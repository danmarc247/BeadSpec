import { useEffect, useRef } from 'react'
import { useAppState } from '../contexts/HashStateContext'
import { readGroupBy, writeGroupBy } from '../stores/layoutStore'

/** Remember the grouping between sessions. A grouping in the URL wins over the stored one. */
export function usePersistedGroupBy() {
  const { state, setState } = useAppState()

  useEffect(() => {
    if (state.groupBy != null) return
    readGroupBy().then(stored => {
      if (stored) setState({ groupBy: stored })
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const previous = useRef(state.groupBy)
  useEffect(() => {
    if (previous.current === state.groupBy) return
    previous.current = state.groupBy
    writeGroupBy(state.groupBy ?? null)  // fire-and-forget
  }, [state.groupBy])
}
