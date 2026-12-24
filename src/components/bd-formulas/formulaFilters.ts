import { defineFilters } from '../../lib/view-filters'
import type { Formula } from './types'

/** The types bd knows (`bd formula list --help`). */
const TYPES = [
  { value: 'workflow', label: 'Workflow' },
  { value: 'expansion', label: 'Expansion' },
  { value: 'aspect', label: 'Aspect' },
  { value: 'convoy', label: 'Convoy' },
]
const LOCATIONS = [
  { value: 'project', label: 'This project' },
  { value: 'shared', label: 'Shared' },
]

export const formulaFilters = defineFilters<Formula>({
  noun: ['formula', 'formulas'],
  text: formula => [formula.name, formula.description],
  filters: [
    { kind: 'choice', id: 'type', label: 'Type', options: TYPES, value: formula => formula.type },
    { kind: 'choice', id: 'location', label: 'Location', single: true, options: LOCATIONS, value: formula => formula.location },
    { kind: 'yes-no', id: 'input', label: 'Input', yes: 'Needs input', no: 'No input needed', value: formula => formula.vars > 0 },
  ],
  sorts: [
    { id: 'name', label: 'Name', by: formula => formula.name },
    { id: 'steps', label: 'Most steps first', by: formula => formula.steps, descending: true },
  ],
})

/** What the filters look at, as one line for the card. */
export function formulaFacts({ type, steps, vars, location }: Formula): string {
  return [
    TYPES.find(option => option.value === type)?.label ?? type,
    steps > 0 && `${steps} ${steps === 1 ? 'step' : 'steps'}`,
    vars > 0 && 'Needs input',
    location === 'shared' && 'Shared',
  ].filter(Boolean).join(' · ')
}

/** The other two types change the steps of a formula. Started alone, they create an issue without content. */
export const canStart = ({ type }: Formula) => type !== 'expansion' && type !== 'aspect'
