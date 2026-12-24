import type { FindingLevel, ScannedFinding } from '../../bindings'
import { defineFilters } from '../../lib/view-filters'

export const LEVELS: ReadonlyArray<{ value: FindingLevel; label: string }> = [
  { value: 'error', label: 'Error' },
  { value: 'warning', label: 'Warning' },
  { value: 'note', label: 'Note' },
]

export const scanFilters = defineFilters<ScannedFinding>({
  noun: ['finding', 'findings'],
  text: ({ finding }) => [finding.message, finding.file, finding.rule, finding.rule_text, finding.code],
  filters: [
    { kind: 'choice', id: 'level', label: 'Level', options: LEVELS, value: ({ finding }) => finding.level },
    { kind: 'choice', id: 'rule', label: 'Rule', value: ({ finding }) => finding.rule },
    { kind: 'choice', id: 'file', label: 'File', value: ({ finding }) => finding.file ?? '', optionLabel: file => file || 'No file' },
    { kind: 'yes-no', id: 'issue', label: 'Issue', yes: 'Has an issue', no: 'No issue yet', value: ({ issue }) => issue !== null },
  ],
  sorts: [
    { id: 'severity', label: 'Most serious first', by: ({ finding }) => finding.priority },
    { id: 'rule', label: 'Rule', by: ({ finding }) => finding.rule },
    { id: 'file', label: 'File', by: ({ finding }) => finding.file },
  ],
  start: { yesNo: { issue: false } },
})
