import type { RunStep } from '../../../bindings'
import type { Tone } from '../shared/tone'

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Not started', tone: 'neutral' },
  active: { label: 'Running', tone: 'info' },
  waiting: { label: 'Waiting', tone: 'neutral' },
  canceling: { label: 'Stopping', tone: 'neutral' },
  completed: { label: 'Done', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  canceled: { label: 'Cancelled', tone: 'neutral' },
  skipped: { label: 'Skipped', tone: 'neutral' },
}

export const runStatus = (status: string) => STATUS[status] ?? { label: status, tone: 'neutral' }

/** Nothing happens in it any more, so it cannot be cancelled either. */
export const isOver = (status: string) => ['completed', 'failed', 'canceled', 'canceling'].includes(status)

const PLACES = ['completed', 'failed', 'active', 'waiting', 'pending']

/** gc lists steps in no order, so the finished ones come first and the skipped ones last. */
export function inOrder(steps: readonly RunStep[]): RunStep[] {
  const place = ({ status }: RunStep) => {
    const at = PLACES.indexOf(status)
    return at < 0 ? PLACES.length : at
  }
  return [...steps].sort((a, b) => place(a) - place(b))
}
