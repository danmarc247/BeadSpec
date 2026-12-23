// Text edits on markdown source. Everything outside the edited range stays byte for byte the same.

export type MarkdownFormat = 'heading' | 'code' | 'checklist' | 'quote'

/** A text area always reports line breaks as `\n`. */
export const toTextareaValue = (text: string) => text.replace(/\r\n?/g, '\n')

/** Applies what the user typed in a text area to `original`, keeping the line endings it did not touch. */
export function applyTextareaValue(original: string, value: string): string {
  const shown = toTextareaValue(original)
  const shortest = Math.min(shown.length, value.length)
  let prefix = 0
  while (prefix < shortest && shown[prefix] === value[prefix]) prefix++
  let suffix = 0
  while (suffix < shortest - prefix && shown[shown.length - 1 - suffix] === value[value.length - 1 - suffix]) suffix++

  const newline = original.includes('\r\n') ? '\r\n' : '\n'
  const typed = value.slice(prefix, value.length - suffix).replace(/\n/g, newline)
  return original.slice(0, originalOffset(original, prefix)) + typed + original.slice(originalOffset(original, shown.length - suffix))
}

/** Maps a text area position to the matching position in text that may contain `\r\n`. */
function originalOffset(original: string, position: number): number {
  let offset = 0
  for (let i = 0; i < position; i++) offset += original.startsWith('\r\n', offset) ? 2 : 1
  return offset
}

export interface TextEdit { start: number; end: number; text: string }

const LINE_PREFIX = { heading: '## ', checklist: '- [ ] ', quote: '> ' }

/** Formats whole lines, from the one where the selection starts to the one where it ends. */
export function formatSelection(value: string, selectionStart: number, selectionEnd: number, format: MarkdownFormat): TextEdit {
  const start = value.lastIndexOf('\n', selectionStart - 1) + 1
  const nextBreak = value.indexOf('\n', selectionEnd)
  const end = nextBreak === -1 ? value.length : nextBreak
  const lines = value.slice(start, end)

  if (format === 'code') {
    const longestRun = Math.max(2, ...[...lines.matchAll(/`+/g)].map(run => run[0].length))
    const fence = '`'.repeat(longestRun + 1)
    return { start, end, text: `${fence}\n${lines}\n${fence}` }
  }
  return { start, end, text: lines.split('\n').map(line => LINE_PREFIX[format] + line).join('\n') }
}
