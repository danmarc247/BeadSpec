import type { SessionLook, SessionRow, SessionTurn, WriteOutcome } from '../../../bindings'
import type { Tone } from '../shared/tone'

type Look = Pick<SessionLook, 'is_busy'> & { session: Pick<SessionRow, 'live' | 'state' | 'waiting_for'> }

export function sessionState({ session, is_busy: isBusy }: Look): { label: string; tone: Tone } {
  if (session.state === 'closed') return { label: 'Ended', tone: 'neutral' }
  if (session.waiting_for) return { label: 'Waiting for your answer', tone: 'warning' }
  if (!session.live) return { label: 'Asleep', tone: 'neutral' }
  if (isBusy === null) return { label: 'Running', tone: 'neutral' }
  return isBusy ? { label: 'Working', tone: 'info' } : { label: 'Ready for a message', tone: 'neutral' }
}

/** With which settings the agent works, as far as gc tells. */
export function settingsText({ model, effort, permission_mode: mode, session }: Pick<SessionLook, 'model' | 'effort' | 'permission_mode'> & { session: Pick<SessionRow, 'provider'> }): string {
  return [
    session.provider, model && `model ${model}`, effort && `effort ${effort}`, mode && `permission mode ${mode}`,
  ].filter(Boolean).join(', ')
}

/** What a message to this session does, before it is sent. */
export function writeHint({ provider, live }: Pick<SessionRow, 'provider' | 'live'>): string {
  const account = `It answers on your ${provider ? `${provider} account` : 'account'}, which can cost money.`
  return live ? `The agent reads it when it is ready. ${account}` : `This wakes the agent. ${account}`
}

export function outcomeText(outcome: Exclude<WriteOutcome, 'sent'>): string {
  return outcome === 'closed'
    ? 'This conversation has ended, so nothing was sent.'
    : 'The agent waits for an answer to its question first, so nothing was sent.'
}

/** Gas City writes to its agents too, so not everything sent to one comes from the user. */
export const speaker = ({ role }: Pick<SessionTurn, 'role'>, agent: string) => role === 'user' ? `To ${agent}` : agent
