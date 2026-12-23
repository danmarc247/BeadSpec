/** Characters that change how a line reads without being seen: controls, direction marks, zero-width ones and tags. */
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff\u{e0000}-\u{e0fff}]/gu

/** Text from outside the app, such as a repository or an issue tracker, so that nothing in it can hide. */
export function visibleText(text: string): string {
  return text
    .replace(HIDDEN, char => `⟨U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`)
    .replace(/\r/g, '␍')
}

/** Also what can be right in prose, but makes a command read like another one: joiners, fillers, tags and odd spaces. */
const HIDDEN_IN_COMMAND = /[\u00a0\u034f\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u3000\u3164\ufe00-\ufe0f\uffa0\u{e0000}-\u{e0fff}]/gu

/** A command that somebody is asked to allow. */
export function visibleCommand(text: string): string {
  return visibleText(text.replace(HIDDEN_IN_COMMAND, char => `⟨U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`))
}
