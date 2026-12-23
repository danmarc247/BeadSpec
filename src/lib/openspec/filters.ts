/** Shared filter definitions for the OpenSpec views. */
import { clearFilter, defineFilters, withYesNo, type FilterState } from '../view-filters'
import type { DeltaOperation } from './parseSpec'
import type { ReviewItem, ReviewState } from './review'
import type { SpecSummary } from './specSearch'

const SPEC_SIZES = [
  { value: 'draft', label: 'Not archived yet' },
  { value: '1-3', label: '1 to 3' },
  { value: '4-10', label: '4 to 10' },
  { value: '11+', label: 'More than 10' },
]

export function specSizeBucket(summary: SpecSummary): string {
  if (!summary.spec) return 'draft'
  const count = summary.spec.requirements.length
  if (count <= 3) return '1-3'
  if (count <= 10) return '4-10'
  return '11+'
}

export const specsFilters = defineFilters<SpecSummary>({
  noun: ['spec', 'specs'],
  text: ({ id, spec }) => [id, spec?.purpose ?? '', ...(spec?.requirements.map(r => r.text) ?? [])],
  filters: [
    {
      kind: 'yes-no',
      id: 'active',
      label: 'Active changes',
      yes: 'Changed by an open change',
      no: 'No open change',
      value: summary => summary.changes.length > 0,
    },
    {
      kind: 'choice',
      id: 'size',
      label: 'Requirements',
      options: SPEC_SIZES,
      value: specSizeBucket,
    },
  ],
  sorts: [
    { id: 'name', label: 'Name', by: summary => summary.id },
    { id: 'requirements', label: 'Most requirements first', by: summary => summary.spec?.requirements.length ?? 0, descending: true },
    { id: 'changes', label: 'Most active changes', by: summary => summary.changes.length, descending: true },
  ],
})

const REVIEW_STATES: Array<{ value: ReviewState; label: string }> = [
  { value: 'open', label: 'Not accepted' },
  { value: 'changed', label: 'Changed since accepted' },
  { value: 'accepted', label: 'Accepted' },
]

const OPERATIONS: Array<{ value: DeltaOperation; label: string }> = [
  { value: 'added', label: 'New' },
  { value: 'modified', label: 'Changed' },
  { value: 'removed', label: 'Removed' },
  { value: 'renamed', label: 'Renamed' },
]

export const requirementFilters = defineFilters<ReviewItem>({
  noun: ['requirement', 'requirements'],
  text: ({ capability, requirement }) => [requirement.name, capability, requirement.text],
  filters: [
    { kind: 'choice', id: 'state', label: 'Review', options: REVIEW_STATES, value: item => item.state },
    { kind: 'choice', id: 'operation', label: 'Change', options: OPERATIONS, value: item => item.requirement.operation },
    { kind: 'choice', id: 'capability', label: 'Spec', value: item => item.capability },
    {
      kind: 'yes-no',
      id: 'comments',
      label: 'Comments',
      yes: 'Has comments',
      no: 'No comments',
      value: item => item.openComments > 0,
    },
  ],
})

const OPEN_STATES: ReviewState[] = ['open', 'changed']

/** Cycles the keyboard F shortcut between all -> not accepted -> commented -> all. */
export function cycleRequirementFilter(state: FilterState): FilterState {
  const states = state.choices.state ?? []
  const isOpenOnly = states.length === OPEN_STATES.length && OPEN_STATES.every(value => states.includes(value)) && state.yesNo.comments === undefined
  const isCommentedOnly = states.length === 0 && state.yesNo.comments === true

  if (!isOpenOnly && !isCommentedOnly) {
    const next = clearFilter(state, 'comments')
    return { ...next, choices: { ...next.choices, state: [...OPEN_STATES] } }
  }
  if (isOpenOnly) {
    return withYesNo(clearFilter(state, 'state'), 'comments', true)
  }
  return clearFilter(clearFilter(state, 'state'), 'comments')
}
