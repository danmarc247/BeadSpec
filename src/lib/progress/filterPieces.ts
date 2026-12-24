import { defineFilters, type Noun } from '../view-filters'
import type { PieceFigures } from './measures'

export type ProgressStateFilter = 'stuck' | 'active' | 'notstarted' | 'closing' | 'writing'

const STATES: ReadonlyArray<{ value: ProgressStateFilter; label: string }> = [
  { value: 'active', label: 'In progress' },
  { value: 'stuck', label: 'Stuck' },
  { value: 'notstarted', label: 'Not started' },
  { value: 'closing', label: 'Ready to close' },
  { value: 'writing', label: 'Still being written' },
]

/** One plan can be in several, such as in progress and stuck. */
export function statesOf(fig: PieceFigures): ProgressStateFilter[] {
  return STATES.map(({ value }) => value).filter(state => {
    if (state === 'active') return fig.hasActiveWork
    if (state === 'stuck') return fig.counts.stuck > 0 || fig.stage === 'stuck'
    return fig.stage === state
  })
}

const define = (noun: Noun) => defineFilters<PieceFigures>({
  noun,
  text: ({ piece }) => [piece.title, piece.slug],
  filters: [
    { kind: 'choice', id: 'state', label: 'State', options: STATES, value: statesOf },
    { kind: 'choice', id: 'area', label: 'Area', value: ({ piece }) => piece.areas },
  ],
  sorts: [
    { id: 'size', label: 'Largest first', by: fig => [-fig.unit.total, -fig.counts.active, fig.piece.title] },
    {
      id: 'active_first', label: 'Active first',
      by: fig => [fig.hasActiveWork ? 0 : 1, -fig.counts.active, -fig.unit.total, fig.piece.title],
    },
    // Without steps there is no percentage, so these go last.
    { id: 'least_complete', label: 'Least complete first', by: fig => [fig.basis === null ? null : fig.pct, -fig.unit.total, fig.piece.title] },
    { id: 'most_stuck', label: 'Most stuck first', by: fig => [-fig.counts.stuck, -fig.unit.total, fig.piece.title] },
    { id: 'name', label: 'Name', by: ({ piece }) => piece.title },
  ],
})

export const progressFilters = define(['plan or group', 'plans and groups'])
/** A project without OpenSpec has no plans. */
export const groupFilters = define(['group', 'groups'])
