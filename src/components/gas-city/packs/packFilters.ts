import { defineFilters } from '../../../lib/view-filters'
import { automaticText, PARTS, partsOf, type PackRow } from './packModel'

const YES_NO = { kind: 'yes-no' } as const

export const packFilters = defineFilters<PackRow>({
  noun: ['pack', 'packs'],
  text: ({ pack, lookup }) => [
    pack.name, pack.description, pack.publisher, pack.registry,
    ...(lookup?.contents ? PARTS.flatMap(({ kind }) => partsOf(lookup.contents!, kind).flatMap(({ name, description }) => [name, description])) : []),
  ],
  filters: [
    {
      kind: 'choice', id: 'adds', label: 'Adds', options: PARTS.map(({ kind, several }) => ({ value: kind, label: several[0].toUpperCase() + several.slice(1) })),
      value: ({ lookup }) => (lookup?.contents ? PARTS.filter(({ kind }) => partsOf(lookup.contents!, kind).length > 0).map(({ kind }) => kind) : []),
    },
    {
      kind: 'choice', id: 'publisher', label: 'Made by', value: ({ pack }) => (pack.maintained ? 'gas-city' : 'community'),
      options: [{ value: 'gas-city', label: 'Gas City' }, { value: 'community', label: 'Community' }],
    },
    { kind: 'choice', id: 'registry', label: 'Registry', value: ({ pack }) => pack.registry ?? '', options: [{ value: '', label: 'Public registry' }] },
    { ...YES_NO, id: 'automatic', label: 'Runs automatically', yes: 'Something does', no: 'Nothing does', value: ({ lookup }) => !!lookup?.contents && automaticText(lookup.contents) !== null },
    { ...YES_NO, id: 'used', label: 'In this city', yes: 'Yes', no: 'No', value: ({ used }) => used.length > 0 },
  ],
  sorts: [
    { id: 'featured', label: 'Featured first', by: ({ pack }) => `${pack.featured ? 0 : 1} ${pack.maintained ? 0 : 1} ${pack.name}` },
    { id: 'name', label: 'Name', by: ({ pack }) => pack.name },
  ],
})
