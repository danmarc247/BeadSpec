/** The versions of a requirement that a review card can show. */
import { diffView, plainView, readRequirement, type RequirementView, type ReviewItem } from './review'

export type CardView = 'main' | 'accepted' | 'text'

export const cardViewLabel = (view: CardView, { requirement }: ReviewItem) => ({
  accepted: 'Since you accepted',
  main: 'Compared to main spec',
  text: requirement.operation === 'removed' ? 'Reason only' : 'New text',
})[view]

const isComparable = ({ requirement, original }: ReviewItem) => !!original && requirement.operation !== 'renamed'

export const cardViews = (item: ReviewItem): CardView[] => [
  ...(item.state === 'changed' ? ['accepted' as const] : []),
  ...(isComparable(item) ? ['main' as const] : []),
  'text',
]

/** The view after `current`, for the keyboard. */
export function nextCardView(item: ReviewItem, current: CardView | undefined): CardView {
  const views = cardViews(item)
  return views[(views.indexOf(current ?? views[0]) + 1) % views.length]
}

/** What a card shows, and a remark on it. */
export function cardContent(item: ReviewItem, view: CardView): { view: RequirementView; note: string | null } {
  const { requirement, original, acceptance } = item
  if (view === 'accepted' && acceptance) {
    const before = readRequirement(acceptance.text)
    if (before) return { view: diffView(before, requirement), note: null }
    return { view: plainView(requirement), note: 'The accepted version cannot be compared with this one.' }
  }
  if (requirement.operation === 'removed' && original && view === 'main') {
    const gone = diffView(original, { ...original, rule: '', scenarios: [] })
    return { view: { rule: [...plainView(requirement).rule, ...gone.rule], scenarios: gone.scenarios }, note: null }
  }
  if (requirement.operation === 'renamed') {
    return original ? { view: plainView(original), note: 'Only the name changes. The text stays as it is in the main spec.' } : { view: plainView(requirement), note: null }
  }
  return { view: view === 'main' && original ? diffView(original, requirement) : plainView(requirement), note: null }
}
