import type { LoopRow, WaitRow } from '../../../bindings'
import type { Tone } from '../shared/tone'

const REASONS: Record<string, string> = {
  approved: 'the result was approved',
  stopped: 'it was stopped',
  no_convergence: 'the limit was reached and the check did not pass',
}

export const isEnded = ({ state }: Pick<LoopRow, 'state'>) => state === 'terminated'

export function loopState({ state, reason }: Pick<LoopRow, 'state' | 'reason'>): { label: string; tone: Tone } {
  if (state === 'waiting_manual') return { label: 'Needs your decision', tone: 'warning' }
  if (state === 'active') return { label: 'Running', tone: 'info' }
  if (state !== 'terminated') return { label: state.replace(/_/g, ' '), tone: 'neutral' }
  if (reason === 'approved') return { label: 'Approved', tone: 'success' }
  return { label: reason === 'no_convergence' ? 'Not passed' : 'Ended', tone: reason === 'no_convergence' ? 'danger' : 'neutral' }
}

export function endText(reason: string | null): string {
  if (!reason) return 'Gas City has not reported yet why it ended.'
  return `It ended because ${REASONS[reason] ?? `of “${reason.replace(/_/g, ' ')}”`}.`
}

/** `2/5` as words. */
export function roundText(iteration: string | null): string | null {
  const [now, limit] = iteration?.split('/') ?? []
  return now && limit ? `Iteration ${now} of ${limit}` : iteration && `Iteration ${iteration}`
}

export const isOpenWait = ({ state }: Pick<WaitRow, 'state'>) => state === 'pending' || state === 'ready'

export function waitState(state: string): { label: string; tone: Tone } {
  if (state === 'pending') return { label: 'Waiting', tone: 'neutral' }
  if (state === 'ready') return { label: 'Continues soon', tone: 'info' }
  return { label: state === 'canceled' ? 'Cancelled' : state.replace(/_/g, ' '), tone: 'neutral' }
}
