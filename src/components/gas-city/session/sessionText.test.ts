import { expect, it } from 'vitest'
import { sessionState, settingsText, writeHint } from './sessionText'

const session = { live: true, state: 'active', waiting_for: null }

it.each([
  [{ session, is_busy: true }, 'Working', 'info'],
  [{ session, is_busy: false }, 'Ready for a message', 'neutral'],
  [{ session, is_busy: null }, 'Running', 'neutral'],
  [{ session: { ...session, waiting_for: 'approval' }, is_busy: true }, 'Waiting for your answer', 'warning'],
  [{ session: { ...session, live: false, state: 'suspended' }, is_busy: null }, 'Asleep', 'neutral'],
  [{ session: { ...session, live: false, state: 'closed' }, is_busy: null }, 'Ended', 'neutral'],
] as const)('describes the state of a session', (look, label, tone) => {
  expect(sessionState(look)).toEqual({ label, tone })
})

it('lists the settings that are known', () => {
  const known = { session: { provider: 'Codex' }, model: 'gpt-5.5', effort: null, permission_mode: 'Full auto' }
  expect(settingsText(known)).toBe('Codex, model gpt-5.5, permission mode Full auto')
  expect(settingsText({ session: { provider: null }, model: null, effort: null, permission_mode: null })).toBe('')
})

it('says before sending that a message wakes an agent and can cost money', () => {
  expect(writeHint({ provider: 'Codex', live: false })).toBe('This wakes the agent. It answers on your Codex account, which can cost money.')
  expect(writeHint({ provider: null, live: true })).toContain('your account')
})
