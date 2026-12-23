import { useEffect, useRef } from 'react'
import { useAppStateValue, useSetAppState } from '../contexts/HashStateContext'
import { readGroupBy, writeGroupBy } from '../stores/layoutStore'

/** Remember the grouping between sessions. A grouping in the URL wins over the stored one. */
export function usePersistedGroupBy() {
  const setState = useSetAppState()
  const groupBy = useAppStateValue(state => state.groupBy)

  useEffect(() => {
    if (groupBy != null) return
    readGroupBy().then(stored => {
      if (stored) setState({ groupBy: stored })
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const previous = useRef(groupBy)
  useEffect(() => {
    if (previous.current === groupBy) return
    previous.current = groupBy
    writeGroupBy(groupBy ?? null)  // fire-and-forget
  }, [groupBy])
}
