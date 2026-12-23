/** True when every typed word appears in one of the texts. */
export function matches(query: string, ...texts: (string | null | undefined)[]): boolean {
  const all = texts.filter(Boolean).join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).every(word => all.includes(word))
}
