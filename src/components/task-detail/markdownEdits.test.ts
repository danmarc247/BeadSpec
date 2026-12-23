import { describe, expect, it } from 'vitest'
import { applyTextareaValue, formatSelection, type MarkdownFormat } from './markdownEdits'

describe('applyTextareaValue', () => {
  it('changes only the typed range and keeps every other byte', () => {
    expect(applyTextareaValue('a\r\nb\r\nc', 'a\nbX\nc')).toBe('a\r\nbX\r\nc')
    expect(applyTextareaValue('a\r\nb\nc\r\n', 'a\nb\nc!\n')).toBe('a\r\nb\nc!\r\n')
    expect(applyTextareaValue('  lead\n\n', 'X  lead\n\n')).toBe('X  lead\n\n')
  })

  it('uses the line ending of the text for new lines', () => {
    expect(applyTextareaValue('a\r\nb', 'a\nnew\nb')).toBe('a\r\nnew\r\nb')
    expect(applyTextareaValue('a\nb', 'a\nnew\nb')).toBe('a\nnew\nb')
  })

  it('returns the original when nothing was typed', () => {
    const original = 'a\r\nb\rc\n'
    expect(applyTextareaValue(original, 'a\nb\nc\n')).toBe(original)
  })

  it('handles deletion, repeated characters and an emptied field', () => {
    expect(applyTextareaValue('aaa\r\naaa', 'aaa\naa')).toBe('aaa\r\naa')
    expect(applyTextareaValue('one\r\ntwo', 'onetwo')).toBe('onetwo')
    expect(applyTextareaValue('one\r\ntwo', '')).toBe('')
  })
})

/** `|` marks the selection. */
function format(marked: string, kind: MarkdownFormat) {
  const start = marked.indexOf('|')
  const end = marked.lastIndexOf('|') - (marked.lastIndexOf('|') > start ? 1 : 0)
  const value = marked.replace(/\|/g, '')
  const edit = formatSelection(value, start, end, kind)
  return value.slice(0, edit.start) + edit.text + value.slice(edit.end)
}

describe('formatSelection', () => {
  it('prefixes every selected line', () => {
    expect(format('one\nt|wo\nth|ree', 'checklist')).toBe('one\n- [ ] two\n- [ ] three')
    expect(format('a\n|quoted|', 'quote')).toBe('a\n> quoted')
    expect(format('|', 'heading')).toBe('## ')
  })

  it('fences code with more backticks than the code contains', () => {
    expect(format('|let a|', 'code')).toBe('```\nlet a\n```')
    expect(format('|```\nx\n```|', 'code')).toBe('````\n```\nx\n```\n````')
  })
})
