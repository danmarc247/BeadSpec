/** Search over the main specs. */
import type { SpecEntry } from '../../bindings'
import { parseMainSpec, type MainSpec } from './parseSpec'

export interface SpecSummary extends SpecEntry {
  /** Null for a spec that only exists in an active change. */
  spec: MainSpec | null
  /** Lowercase text of the id, purpose and requirements. */
  searchText: string
}

export const summariseSpecs = (entries: SpecEntry[]): SpecSummary[] => entries.map(entry => ({
  ...entry,
  spec: entry.file && parseMainSpec(entry.file.text),
  searchText: `${entry.id}\n${entry.file?.text ?? ''}`.toLowerCase(),
}))

const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)

/** Specs that contain every word. Matches in the name come first. */
export function searchSpecs(specs: SpecSummary[], query: string): SpecSummary[] {
  const words = wordsOf(query)
  if (words.length === 0) return specs
  const inName = ({ id }: SpecSummary) => words.every(word => id.toLowerCase().includes(word))
  const matches = specs.filter(({ searchText }) => words.every(word => searchText.includes(word)))
  return [...matches.filter(inName), ...matches.filter(spec => !inName(spec))]
}

/** Requirements of a spec that contain every word, or all of them when only the rest of the spec matches. */
export function matchingRequirements({ spec }: SpecSummary, query: string): { requirements: MainSpec['requirements']; isFiltered: boolean } {
  const requirements = spec?.requirements ?? []
  const words = wordsOf(query)
  const matches = requirements.filter(({ text }) => words.every(word => text.toLowerCase().includes(word)))
  const isFiltered = words.length > 0 && matches.length > 0 && matches.length < requirements.length
  return { requirements: isFiltered ? matches : requirements, isFiltered }
}
