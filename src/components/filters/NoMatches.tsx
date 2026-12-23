import type { ViewFiltersHandle } from '../../hooks/useViewFilters'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Icon } from '../ui/Icon'
import { countText, type Noun } from './countText'

/** Shown in place of a list whose rows are all hidden by filters. Not for a list without data. */
export function NoMatches<T>({ view, noun }: { view: ViewFiltersHandle<T>; noun: Noun }) {
  return (
    <EmptyState
      icon={<Icon name="FilterX" size="lg" />}
      title="Nothing matches these filters"
      description={`Without filters there ${view.total === 1 ? 'is' : 'are'} ${countText(view.total, noun)}.`}
      action={<Button variant="secondary" size="sm" onClick={view.clear}>Clear filters</Button>}
    />
  )
}
