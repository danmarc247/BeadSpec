import { defineFilters, type Filter } from '../../lib/view-filters'
import { kindLabel, type NoteRow } from './notes'

const FILTERS: Array<Filter<NoteRow>> = [
  { kind: 'choice', id: 'kind', label: 'Kind', value: row => row.kind, optionLabel: kind => kind ? kindLabel(kind) : 'Without a kind' },
  {
    kind: 'choice', id: 'about', label: 'About', value: row => row.issue ? 'issue' : row.plan ? 'plan' : 'other',
    options: [{ value: 'issue', label: 'An issue' }, { value: 'plan', label: 'A plan' }, { value: 'other', label: 'Something else' }],
  },
  { kind: 'date', id: 'saved', label: 'Saved', value: row => row.at, presets: ['today', '7d', '30d'] },
]

const definition = (filters: Array<Filter<NoteRow>>) => defineFilters<NoteRow>({
  noun: ['note', 'notes'],
  text: row => [row.search],
  filters,
  sorts: [
    { id: 'newest', label: 'Newest first', by: row => row.at, descending: true },
    { id: 'oldest', label: 'Oldest first', by: row => row.at },
  ],
})

export const noteFilters = definition(FILTERS)

/** While Git details are shown. */
export const noteFiltersWithGit = definition([
  ...FILTERS,
  { kind: 'choice', id: 'branch', label: 'Branch', value: row => row.branch ?? '', optionLabel: branch => branch || 'Without a branch' },
])
