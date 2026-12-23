import { ACTIONS, type NeedItem } from '../../lib/needs-you/items'
import { ACTION_LABELS, reasonOf } from '../../lib/needs-you/words'
import { defineFilters } from '../../lib/view-filters'

export interface NeedRow {
  item: NeedItem
  isNew: boolean
}

const PLACES: Partial<Record<NeedItem['kind'], string>> = {
  session: 'city', mail: 'city', failed: 'city', stuck: 'city', plan: 'plans',
}

export const needFilters = defineFilters<NeedRow>({
  noun: ['item', 'items'],
  text: ({ item }) => [item.title, item.issueId, reasonOf(item), item.kind === 'question' ? item.issue.text : null],
  filters: [
    { kind: 'choice', id: 'action', label: 'To do', value: row => row.item.action, options: ACTIONS.map(value => ({ value, label: ACTION_LABELS[value].title })) },
    {
      kind: 'choice', id: 'place', label: 'From', value: row => PLACES[row.item.kind] ?? 'issues',
      options: [{ value: 'issues', label: 'Issues' }, { value: 'plans', label: 'Plans' }, { value: 'city', label: 'Gas City' }],
    },
    { kind: 'yes-no', id: 'new', label: 'New', yes: 'New since last time', no: 'Seen before', value: row => row.isNew },
    { kind: 'yes-no', id: 'holds', label: 'Holds up work', yes: 'Others wait for it', no: 'Nothing waits for it', value: row => row.item.holds > 0 },
  ],
  sorts: [
    { id: 'suggested', label: 'What to do first' },
    { id: 'oldest', label: 'Oldest first', by: row => row.item.since === null ? null : Date.parse(row.item.since) },
    { id: 'newest', label: 'Newest first', by: row => row.item.since === null ? null : Date.parse(row.item.since), descending: true },
  ],
})
