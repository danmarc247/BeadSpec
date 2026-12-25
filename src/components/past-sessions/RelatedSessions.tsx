import { useSessionSearchStore } from '../../stores/sessionSearch'
import { onDemand } from '../onDemand'

export interface RelatedSessionsProps {
  project: string
  name: string
  what: 'issue' | 'plan'
  framed?: boolean
}

/** Loads on demand so past-sessions code stays out of the first load while switched off. */
export const RelatedSessions = onDemand<RelatedSessionsProps>(
  async () => (await import('./RelatedSessionsPanel')).RelatedSessionsPanel,
  { useWanted: () => useSessionSearchStore(state => state.enabled) },
)
