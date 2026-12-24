import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listReviews } from '../../ipc'
import type { ReviewEntry } from '../../bindings'
import { useViewFilters } from '../../hooks/useViewFilters'
import { errorMessage } from '../../lib/errorMessage'
import { useGitViews } from '../../stores/moduleSettings'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { ReviewRow } from '../reviews/ReviewRow'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { reviewFilters, reviewFiltersWithoutGit } from './healthFilters'

const PULL_REQUEST = 'pr-review'
const NO_REVIEWS: ReviewEntry[] = []

export function ReviewsHealthTab({ project }: { project: string }) {
  const gitViews = useGitViews()
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
  const { data = NO_REVIEWS, error, isLoading, refetch } = useQuery({
    queryKey: ['reviews', project, 'all'],
    queryFn: () => listReviews(project, { scope: 'All' }),
    enabled: !!project,
    retry: false,
  })
  const reviews = useMemo(() => (gitViews ? data : data.filter(review => review.kind_raw !== PULL_REQUEST)), [data, gitViews])
  const view = useViewFilters('reviews', gitViews ? reviewFilters : reviewFiltersWithoutGit, reviews)
  const groups = useMemo(() => {
    const grouped = new Map<string, ReviewEntry[]>()
    for (const review of view.rows) {
      const branch = gitViews ? review.branch ?? 'No branch' : 'All reviews'
      const rows = grouped.get(branch)
      if (rows) rows.push(review)
      else grouped.set(branch, [review])
    }
    return [...grouped].sort(([a], [b]) => a.localeCompare(b))
  }, [gitViews, view.rows])

  const toggle = (branch: string) => setCollapsed(before => {
    const next = new Set(before)
    if (!next.delete(branch)) next.add(branch)
    return next
  })

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {!error && <ViewFilterBar view={view} />}
      <div className="min-h-0 flex-1 overflow-auto p-5">
        {error ? (
          <ErrorState title="Could not load reviews" description={errorMessage(error)} retry={() => void refetch()} />
        ) : isLoading ? (
          <div role="status" aria-label="Loading reviews"><TaskRowSkeleton /><TaskRowSkeleton /><TaskRowSkeleton /></div>
        ) : reviews.length === 0 ? (
          <EmptyState
            icon={<Icon name="FileText" size="lg" />}
            title="No reviews captured yet"
            description="Run a review skill and pipe its output through scripts/bd-capture-review.sh."
          />
        ) : groups.length === 0 ? <NoMatches view={view} /> : (
          <div className="space-y-3">
            {groups.map(([branch, rows]) => {
              const isOpen = !collapsed.has(branch)
              return (
                <section key={branch} aria-label={branch} className="rounded border border-(--color-border) bg-(--color-bg)/30">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-expanded={isOpen}
                    onClick={() => toggle(branch)}
                    className="h-auto w-full justify-between rounded-none border-0 px-3 py-2 text-left"
                  >
                    <span className="font-mono text-xs text-(--color-fg-muted)">{branch}</span>
                    <span className="text-xs text-(--color-fg-subtle)">{rows.length}</span>
                  </Button>
                  {isOpen && <div className="space-y-2 border-t border-(--color-border) p-2">{rows.map(review => <ReviewRow key={review.key} review={review} />)}</div>}
                </section>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
