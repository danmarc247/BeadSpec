/** Characters that change how a line reads without being seen: controls, direction marks, zero-width ones and tags. */
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e0fff}]/gu

/** Text from outside the app, such as a repository or an issue tracker, so that nothing in it can hide. */
export function visibleText(text: string): string {
  return text
    .replace(HIDDEN, char => `⟨U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`)
    .replace(/\r/g, '␍')
}
