import type { ChangeSummary } from '../../bindings'
import { defineFilters, type Filter } from '../../lib/view-filters'
import { deriveChangeStatus } from './ChangeCard'

/** `last_modified` is in seconds since 1970, as text. */
const changedAt = ({ info }: ChangeSummary) => (info.last_modified ? Number(info.last_modified) * 1000 : null)
/** 0 to 1, or null without steps. */
const finished = ({ tasks }: ChangeSummary) => (tasks.state === 'counted' && tasks.total > 0 ? tasks.done / tasks.total : null)

const status: Filter<ChangeSummary> = {
  kind: 'choice', id: 'status', label: 'Status', value: deriveChangeStatus,
  options: [
    { value: 'draft', label: 'Draft' },
    { value: 'not_started', label: 'Not started' },
    { value: 'in_progress', label: 'In progress' },
    { value: 'complete', label: 'Complete' },
  ],
}
const others: Array<Filter<ChangeSummary>> = [
  { kind: 'choice', id: 'spec', label: 'Spec', value: ({ info }) => info.specs },
  { kind: 'date', id: 'changed', label: 'Changed', presets: ['today', '7d', '30d'], value: changedAt },
]

const define = (filters: Array<Filter<ChangeSummary>>) => defineFilters<ChangeSummary>({
  noun: ['change', 'changes'],
  text: ({ info }) => [info.name, ...info.specs],
  filters,
  sorts: [
    { id: 'listed', label: 'As listed' },
    { id: 'newest', label: 'Last changed first', by: changedAt, descending: true },
    { id: 'name', label: 'Name', by: ({ info }) => info.name },
    { id: 'least', label: 'Least complete first', by: finished },
    { id: 'most', label: 'Most complete first', by: finished, descending: true },
  ],
})
export const activeChangeFilters = define([status, ...others])
/** Every archived change has the same status. */
export const archivedChangeFilters = define(others)
