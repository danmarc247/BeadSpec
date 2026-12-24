import type { ProcessSummary } from '../../bindings'
import { defineFilters } from '../../lib/view-filters'

export const NO_CLUSTER = 'No cluster'

export const flowFilters = defineFilters<ProcessSummary>({
  noun: ['flow', 'flows'],
  text: flow => [flow.name, flow.entry_file, flow.cluster],
  filters: [
    { kind: 'choice', id: 'cluster', label: 'Cluster', value: flow => flow.cluster ?? '', optionLabel: cluster => cluster || NO_CLUSTER },
    { kind: 'yes-no', id: 'crosses', label: 'Reach', yes: 'Passes through other clusters', no: 'Stays in one cluster', value: flow => flow.crosses_clusters },
  ],
  sorts: [
    { id: 'index', label: 'As in the index' },
    { id: 'name', label: 'Name', by: flow => flow.name },
    { id: 'longest', label: 'Most steps first', by: flow => flow.step_count, descending: true },
    { id: 'file', label: 'File', by: flow => flow.entry_file },
  ],
})
