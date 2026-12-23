import { describe, expect, it } from 'vitest'
import recorded from '../../../src-tauri/tests/fixtures/needs-you/list.json'
import { parseOptions, textWithoutOptions } from './options'

const described = (id: string) => {
  const issue: { description?: string } | undefined = recorded.find(candidate => candidate.id === id)
  return issue?.description ?? null
}

describe('parseOptions', () => {
  it('reads a recorded question that lists its options', () => {
    expect(parseOptions(described('harbor-eb7'))).toEqual([
      { label: 'Yellow', detail: 'easy to read in fog' },
      { label: 'White', detail: 'matches the old signs' },
    ])
  })

  it.each([
    ['## Options\n- Yes\n- No'],
    ['**Options:**\n* Yes\n* No'],
    ['Which one?\n\nChoices\n\n1) Yes\n\n2) No\n\nThanks!'],
    ['Alternatives:\r\nA) Yes\r\nB) No'],
  ])('accepts %j', text => {
    expect(parseOptions(text)?.map(option => option.label)).toEqual(['Yes', 'No'])
  })

  it('keeps lines that belong to an option with it', () => {
    expect(parseOptions('Options:\n- **Keep**: nothing\n  changes\n- **Drop**\n  - saves space'))
      .toEqual([{ label: 'Keep', detail: 'nothing changes' }, { label: 'Drop', detail: 'saves space' }])
  })

  it('gives the text without the list, and keeps what is around it', () => {
    expect(textWithoutOptions('Which one?\n\nOptions:\n- **Keep**: nothing\n  changes\n- Drop\n\nAsk Mira first.')).toBe('Which one?\n\nAsk Mira first.')
    expect(textWithoutOptions('## Options\n- Yes\n- No')).toBe('')
    expect(textWithoutOptions('Which?\r\n\r\nOptions:\r\n- Yes\r\n- No\r\n\r\n## Notes\r\nNone')).toBe('Which?\n\n## Notes\nNone')
  })

  it('leaves the text alone when it has no clear options', () => {
    expect(textWithoutOptions('Options:\n- Yes')).toBe('Options:\n- Yes')
  })

  it.each([
    ['options within a sentence', described('harbor-n3v')],
    ['a list without a heading', 'Please check:\n- the pump\n- the valve'],
    ['a single entry', 'Options:\n- Yes'],
    ['the same option twice', 'Options:\n- Yes\n- yes'],
    ['two lists of options', 'Options:\n- A\n- B\n\nOptions:\n- C\n- D'],
    ['an example in a code block', '```\nOptions:\n- A\n- B\n```'],
    ['too many entries', `Options:\n${Array.from({ length: 10 }, (_, i) => `- ${i}`).join('\n')}`],
    ['text between heading and list', 'Options:\nas discussed\n- A\n- B'],
    ['no text', null],
  ])('leaves %s as text', (_, text) => {
    expect(parseOptions(text)).toBeNull()
  })
})
