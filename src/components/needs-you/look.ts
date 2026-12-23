import type { NeedAction, NeedItem } from '../../lib/needs-you/items'
import type { IconName } from '../ui/Icon'

/** Red for what failed, amber for what waits for a person, and no colour for what is only left open. */
export function lookOf(item: NeedItem): { icon: IconName; color: string } {
  if (item.kind === 'failed') return { icon: 'CircleX', color: 'text-(--color-danger)' }
  return ACTION_LOOK[item.action]
}

export const ACTION_LOOK: Record<NeedAction, { icon: IconName; color: string }> = {
  answer: { icon: 'MessageCircleQuestion', color: 'text-(--color-warning)' },
  decide: { icon: 'Split', color: 'text-(--color-warning)' },
  repair: { icon: 'TriangleAlert', color: 'text-(--color-warning)' },
  close: { icon: 'CircleCheck', color: 'text-(--color-fg-muted)' },
}
