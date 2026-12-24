import type { SimilarIssue } from '../bindings'

const FILLER = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'when', 'into', 'not', 'are', 'can', 'should', 'have', 'has', 'does'])

const words = (title: string) =>
  [...new Set(title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 2 && !FILLER.has(word)))]

/** Two forms of one word, such as "reservation" and "reservations". */
const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)))

/**
 * A small stand-in for src-tauri/src/similar.rs, which also finds spelling mistakes and
 * languages without spaces, and does not compare every title.
 */
export function similarTitles(title: string, issues: Iterable<SimilarIssue>): SimilarIssue[] {
  const wanted = words(title)
  const found: Array<{ issue: SimilarIssue; score: number }> = []
  for (const { id, title: other, status } of issues) {
    const own = words(other)
    const shared = wanted.filter(word => own.some(candidate => alike(word, candidate))).length
    const score = shared / (shared + 0.7 * (wanted.length - shared) + 0.3 * Math.max(0, own.length - shared))
    if (shared >= 2 && score >= 0.5) found.push({ issue: { id, title: other, status }, score: status === 'closed' ? score * 0.85 : score })
  }
  return found.sort((a, b) => b.score - a.score).slice(0, 5).map(({ issue }) => issue)
}
