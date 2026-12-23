import { expect, it } from 'vitest'
import { visibleText } from './visibleText'

it('shows characters that nobody sees', () => {
  expect(visibleText('a\u202eb\u200bc')).toBe('a⟨U+202E⟩b⟨U+200B⟩c')
  // Tag characters can hold a whole sentence.
  expect(visibleText('a\u{e0041}')).toBe('a⟨U+E0041⟩')
  expect(visibleText('Überfahrt 👩‍💻 עברית')).toBe('Überfahrt 👩‍💻 עברית')
})
