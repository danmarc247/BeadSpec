import type { SearchResult } from '../bindings'

const FILLER = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'when', 'into', 'not', 'are', 'can', 'should', 'have', 'has', 'does'])

const significant = (title: string) =>
  [...new Set(title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 2 && !FILLER.has(word)))]

/** Two forms of one word, such as "reservation" and "reservations". */
const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)))

/** The words to look for: the longest say most about what an issue is about. */
export function searchWords(title: string): string[] {
  return significant(title).sort((a, b) => b.length - a.length).slice(0, 3)
}

const MAX_SHOWN = 3
const ENOUGH = 0.5

/** Issues whose title shares at least half of its words with this one, closest first. */
export function similarTitles(title: string, candidates: readonly SearchResult[]): SearchResult[] {
  const words = significant(title)
  if (words.length < 2) return []
  const seen = new Set<string>()
  return candidates
    .flatMap(issue => {
      if (seen.has(issue.id)) return []
      seen.add(issue.id)
      const other = significant(issue.title)
      const shared = words.filter(word => other.some(candidate => alike(word, candidate))).length
      const share = shared / Math.max(words.length, other.length)
      return shared >= 2 && share >= ENOUGH ? [{ issue, share }] : []
    })
    .sort((a, b) => b.share - a.share)
    .slice(0, MAX_SHOWN)
    .map(({ issue }) => issue)
}
