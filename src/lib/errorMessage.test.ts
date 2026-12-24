import { expect, it } from 'vitest'
import { errorMessage } from './errorMessage'

it('reads an Error and the plain string of a Tauri command, and uses the fallback for anything else', () => {
  expect(errorMessage(new Error('gone'), 'Unknown')).toBe('gone')
  expect(errorMessage('bd failed', 'Unknown')).toBe('bd failed')
  expect(errorMessage({ code: 1 }, 'Could not load.')).toBe('Could not load.')
  expect(errorMessage(null, '')).toBe('')
  expect(errorMessage(42)).toBe('42')
})
