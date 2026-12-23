import type { ActivityEvent } from '../../bindings'
import { defineFilters } from '../../lib/view-filters'

/** "gitnexus.index_refreshed" says its source twice, and older events leave it out. */
export const kindOf = (event: ActivityEvent) => event.kind.replace(/^(bd|beads|gitnexus|hook)\./, '')

export function kindLabel(kind: string): string {
  const words = kind.replace(/[._-]+/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const SOURCES = [{ value: 'bd', label: 'Beads' }, { value: 'hook', label: 'Hooks' }, { value: 'gitnexus', label: 'GitNexus' }]
const sourceOf = (event: ActivityEvent) => (event.source === 'beads' ? 'bd' : event.source)

export function sourceLabel(event: ActivityEvent): string {
  const source = sourceOf(event)
  return SOURCES.find(option => option.value === source)?.label ?? source
}

export const activityFilters = defineFilters<ActivityEvent>({
  noun: ['event', 'events'],
  // Events without details have the JSON text "null".
  text: event => [
    event.summary, sourceLabel(event), kindLabel(kindOf(event)), event.correlation_id, event.detail === 'null' ? '' : event.detail,
  ],
  filters: [
    { kind: 'choice', id: 'source', label: 'Source', options: SOURCES, value: sourceOf },
    { kind: 'choice', id: 'kind', label: 'Event', value: kindOf, optionLabel: kindLabel },
    // No longer ranges: the app keeps events for seven days.
    { kind: 'date', id: 'when', label: 'When', presets: ['hour', 'today'], value: event => event.ts },
  ],
  // A live feed has one order. New events appear at the top.
  sorts: [{ id: 'newest', label: 'Newest first', by: event => Date.parse(event.ts), descending: true }],
})
