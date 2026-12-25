import { useState } from 'react'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useSessionHits } from '../../hooks/useSessionSearch'
import type { SessionSearchState } from '../../lib/hashState'
import { cn } from '../../lib/cn'
import { useSessionSearchStore } from '../../stores/sessionSearch'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { CassProblem, HitText } from './parts'
import type { RelatedSessionsProps } from './RelatedSessions'

const SHOWN = 5

/** Past sessions that name an issue or a plan. CASS is asked when the section is opened, never before. */
export function RelatedSessionsPanel({ project, name, what, framed = false }: RelatedSessionsProps) {
  const enabled = useSessionSearchStore(state => state.enabled)
  const [open, setOpen] = useState(false)
  const [everywhere, setEverywhere] = useState<true | undefined>(undefined)
  const setState = useSetAppState()
  // The quotes keep the parts of a name together.
  const search: SessionSearchState = { text: `"${name}"`, everywhere }
  const found = useSessionHits(project, search, { wanted: open })
  if (!enabled) return null
  const hits = found.data?.pages[0]?.hits ?? []
  const show = (hit?: number) => setState({ view: 'past-sessions', sessions: { ...search, hit } })

  return (
    <section aria-label="Past sessions" data-tour="related-sessions" className={cn('overflow-hidden', framed && 'rounded-lg border border-(--color-border)')}>
      <Button
        variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}
        className="h-auto w-full justify-between rounded-none border-0 px-4 py-3 text-left font-normal hover:bg-(--color-surface-hi)/30"
      >
        <span className="text-xs font-medium text-(--color-fg-muted)">Past sessions</span>
        <Icon name="ChevronDown" size="sm" className={cn('text-(--color-fg-subtle) transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
      </Button>
      {open && (
        <div className="border-t border-(--color-border)/60">
          {found.isPending ? <div role="status" aria-label="Searching" className="p-4"><Skeleton className="h-10 w-full" /></div>
            : found.error ? <CassProblem error={found.error} project={project} retry={() => void found.refetch()} />
            : hits.length === 0 ? (
              <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm text-(--color-fg-muted)">
                <p>{found.data.pages[0].timed_out ? 'CASS stopped before it had searched everything.' : `No session ${everywhere ? '' : 'in this project folder '}names this ${what}.`}</p>
                {!everywhere && <Button size="sm" onClick={() => setEverywhere(true)}>Search in all projects</Button>}
              </div>
            ) : (
              <>
                <ul>
                  {hits.slice(0, SHOWN).map((hit, index) => (
                    <li key={index}>
                      <Button
                        variant="ghost" onClick={() => show(index)}
                        className="h-auto w-full flex-col items-start gap-1 rounded-none border-0 border-b border-(--color-border) px-4 py-2.5 text-left font-normal whitespace-normal focus-visible:outline-offset-[-2px]"
                      >
                        <HitText hit={hit} showProject={everywhere === true} />
                      </Button>
                    </li>
                  ))}
                </ul>
                <div className="px-4 py-2.5"><Button size="sm" onClick={() => show()}>Show all in Past sessions</Button></div>
              </>
            )}
        </div>
      )}
    </section>
  )
}
