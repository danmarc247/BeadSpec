import { NoMatches } from '../components/filters/NoMatches'
import { ViewFilterBar } from '../components/filters/ViewFilterBar'
import { EmptyState } from '../components/ui/EmptyState'
import { Icon } from '../components/ui/Icon'
import { useViewFilters } from '../hooks/useViewFilters'
import { defineFilters } from '../lib/view-filters'

interface Session { id: string; title: string; agent: string | null; running: boolean; startedAt: string }

const sessionFilters = defineFilters<Session>({
  text: session => [session.title, session.id],
  filters: [
    { kind: 'choice', id: 'agent', label: 'Agent', value: session => session.agent ?? '', optionLabel: name => name || 'No agent' },
    { kind: 'yes-no', id: 'running', label: 'State', yes: 'Running', no: 'Stopped', value: session => session.running },
    { kind: 'date', id: 'started', label: 'Started', presets: ['today', '7d', '30d'], value: session => session.startedAt },
  ],
  sorts: [
    { id: 'newest', label: 'Newest first', by: session => Date.parse(session.startedAt), descending: true },
    { id: 'title', label: 'Title', by: session => session.title },
  ],
})
const NOUN = ['session', 'sessions'] as const

export function SessionList({ sessions }: { sessions: Session[] }) {
  const view = useViewFilters('example-sessions', sessionFilters, sessions)
  if (view.total === 0) return <EmptyState icon={<Icon name="Clock" />} title="No sessions yet" />
  return (
    <>
      <ViewFilterBar view={view} noun={NOUN} />
      {view.rows.length === 0
        ? <NoMatches view={view} noun={NOUN} />
        : <ul>{view.rows.map(session => <li key={session.id}>{session.title}</li>)}</ul>}
    </>
  )
}
