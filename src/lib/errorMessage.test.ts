import { expect, it } from 'vitest'
import { errorMessage, failureText } from './errorMessage'

it('reads an Error and the plain string of a Tauri command, and uses the fallback for anything else', () => {
  expect(errorMessage(new Error('gone'), 'Unknown')).toBe('gone')
  expect(errorMessage('bd failed', 'Unknown')).toBe('bd failed')
  expect(errorMessage({ code: 1 }, 'Could not load.')).toBe('Could not load.')
  expect(errorMessage(null, '')).toBe('')
  expect(errorMessage(42)).toBe('42')
})

it('does not call a change failed when its result is unknown', () => {
  expect(failureText('Not archived.', 'The files changed.')).toBe('Not archived. The files changed.')
  const lost = 'openspec timed out. It gave no answer within 120 seconds. The result is unknown.'
  expect(failureText('Not archived.', lost)).toBe(lost)
})
