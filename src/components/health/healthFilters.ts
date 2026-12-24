import type { ReviewEntry, SessionSnapshot, WorkerFinding } from '../../bindings'
import { PRIORITIES } from '../../lib/priority'
import { statusLabel } from '../../lib/status'
import { defineFilters, type Filter } from '../../lib/view-filters'

const reviewKind: Filter<ReviewEntry> = {
  kind: 'choice', id: 'kind', label: 'Kind', value: review => review.kind_raw,
  options: [
    { value: 'code-review', label: 'Code review' },
    { value: 'pr-review', label: 'Pull request review' },
    { value: 'security-review', label: 'Security review' },
  ],
}
const reviewDate: Filter<ReviewEntry> = {
  kind: 'date', id: 'date', label: 'Date', presets: ['today', '7d', '30d'], value: review => (review.ts_epoch ? review.ts_epoch * 1000 : null),
}
const reviewBranch: Filter<ReviewEntry> = {
  kind: 'choice', id: 'branch', label: 'Branch', value: review => review.branch ?? '', optionLabel: branch => branch || 'No branch',
}

const defineReviewFilters = (filters: Array<Filter<ReviewEntry>>) => defineFilters<ReviewEntry>({
  noun: ['review', 'reviews'],
  text: review => [review.title, review.body, review.task_id],
  filters,
  sorts: [
    { id: 'newest', label: 'Newest first', by: review => review.ts_epoch, descending: true },
    { id: 'oldest', label: 'Oldest first', by: review => review.ts_epoch },
    { id: 'title', label: 'Title', by: review => review.title },
  ],
})
export const reviewFilters = defineReviewFilters([reviewKind, reviewBranch, reviewDate])
/** Branches are not shown while the Git views are off. */
export const reviewFiltersWithoutGit = defineReviewFilters([reviewKind, reviewDate])

export const sessionFilters = defineFilters<SessionSnapshot>({
  noun: ['session', 'sessions'],
  text: session => [session.name, session.id],
  filters: [
    { kind: 'yes-no', id: 'saved', label: 'Saved', yes: 'Automatically', no: 'By hand', value: session => session.is_auto },
    { kind: 'date', id: 'date', label: 'Date', presets: ['today', '7d', '30d'], value: session => session.created_at },
  ],
  sorts: [
    { id: 'newest', label: 'Newest first', by: session => session.created_at, descending: true },
    { id: 'oldest', label: 'Oldest first', by: session => session.created_at },
    { id: 'name', label: 'Name', by: session => session.name },
  ],
})

export const workerFindingFilters = defineFilters<WorkerFinding>({
  noun: ['finding', 'findings'],
  text: finding => [finding.title, finding.issue_id, finding.worker, finding.notes_first_line],
  filters: [
    { kind: 'choice', id: 'worker', label: 'Worker', value: finding => finding.worker },
    {
      kind: 'choice', id: 'priority', label: 'Priority', value: finding => String(finding.priority),
      options: PRIORITIES.map(({ value, code, name }) => ({ value: String(value), label: `${code} ${name}` })),
      optionLabel: value => `P${value}`,
    },
    { kind: 'choice', id: 'status', label: 'Status', value: finding => finding.status, optionLabel: statusLabel },
    { kind: 'date', id: 'created', label: 'Created', presets: ['today', '7d', '30d'], value: finding => finding.created_at },
  ],
  sorts: [
    { id: 'priority', label: 'Highest priority first', by: finding => [finding.priority, -Date.parse(finding.created_at), finding.issue_id] },
    { id: 'newest', label: 'Newest first', by: finding => finding.created_at, descending: true },
    { id: 'title', label: 'Title', by: finding => finding.title },
  ],
})
