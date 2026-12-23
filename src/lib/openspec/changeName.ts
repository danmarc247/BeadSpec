const MAX_LENGTH = 200
const FILLER = new Set(['a', 'an', 'the', 'to', 'of', 'for', 'and', 'so', 'that', 'we', 'i', 'should', 'can', 'is', 'are', 'be', 'it'])

/** Suggests a name for a change, such as `show-tide-times` for “Show the tide times”. */
export function suggestChangeName(description: string): string {
  const words = description.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? []
  const start = words.findIndex(word => /^[a-z]/.test(word) && !FILLER.has(word))
  return start < 0 ? '' : words.slice(start).filter(word => !FILLER.has(word)).slice(0, 5).join('-').slice(0, 60).replace(/-$/, '')
}

/** Why OpenSpec would refuse this name, or null. */
export function changeNameProblem(name: string, taken: Iterable<string>): string | null {
  if (!name) return null
  if (/[A-Z\s_]/.test(name)) return 'Use lowercase letters and hyphens, such as “show-tide-times”.'
  if (!/^[a-z]/.test(name)) return 'Start with a letter.'
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return 'Use only lowercase letters, numbers and single hyphens.'
  if (name.length > MAX_LENGTH) return `Use at most ${MAX_LENGTH} characters.`
  return new Set(taken).has(name) ? 'There is already a change with this name.' : null
}
