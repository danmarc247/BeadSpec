/** Issues belong to a plan by the label `openspec:<slug of the plan>`. */
const PREFIX = 'openspec:'
/** Says that the work rests, and names no plan. */
export const PAUSED_LABEL = `${PREFIX}paused`

export const planLabel = (slug: string) => `${PREFIX}${slug}`
export const isPlanLabel = (label: string) => label.startsWith(PREFIX) && label !== PAUSED_LABEL && label.length > PREFIX.length

/** Slug of the plan that an issue belongs to. */
export function planOf({ labels }: { labels: readonly string[] }): string | null {
  return labels.find(isPlanLabel)?.slice(PREFIX.length) ?? null
}

/** "wind-warnings" becomes "Wind warnings". */
export function planTitle(slug: string): string {
  const words = slug.split(/[-_]/).filter(Boolean).join(' ')
  return words ? words[0].toUpperCase() + words.slice(1) : slug
}
