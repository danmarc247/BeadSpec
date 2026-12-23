import { describe, expect, it } from 'vitest'
import { diffLines, diffSequence, diffWords, type DiffLine, type DiffRun } from './diff'
import { inlineWords, markdownLines } from './inline'

const show = (runs: DiffRun[]) =>
  runs.map(run => ({ same: run.text, added: `{+${run.text}+}`, removed: `[-${run.text}-]` })[run.side]).join('')
const lines = (diff: DiffLine[]) => diff.map(line => `${line.side}: ${show(line.runs)}`)
const words = (before: string, after: string) => show(diffWords(inlineWords(before), inlineWords(after)))

describe('inlineWords', () => {
  const styles = (text: string) => {
    const result: string[] = []
    for (const { text: word, style } of inlineWords(text)) if (style !== 'plain') result.push(`${style}:${word}`)
    return result
  }

  it('reads code, bold and italic text', () => {
    expect(styles('Run `bd ready` and **stop** or *wait* or _rest_')).toEqual(
      ['code:bd', 'code: ', 'code:ready', 'strong:stop', 'em:wait', 'em:rest'])
  })

  it('leaves names and lone marks alone', () => {
    expect(styles('snake_case_name, 2 * 3 * 4, a ` tick and **open')).toEqual([])
  })

  it('keeps every character of plain text', () => {
    const text = 'Zürich – 東京 (a.b) "x"'
    expect(inlineWords(text).map(word => word.text).join('')).toBe(text)
  })
})

describe('markdownLines', () => {
  it('joins wrapped paragraphs and keeps lists, code and tables', () => {
    const read = markdownLines('One two\nthree.\n\n- first\n  more\n  - nested\n1. numbered\n\n```ts\nlet a = 1\n\nlet b\n```\n| a | b |\n')
    expect(read.map(line => [line.kind, line.depth, line.marker, line.words.map(word => word.text).join('')])).toEqual([
      ['text', 0, null, 'One two three.'],
      ['bullet', 0, null, 'first more'],
      ['bullet', 1, null, 'nested'],
      ['bullet', 0, '1.', 'numbered'],
      ['code', 0, null, 'let a = 1'],
      ['code', 0, null, ''],
      ['code', 0, null, 'let b'],
      ['code', 0, null, '| a | b |'],
    ])
  })
})

describe('diffSequence', () => {
  it('turns one list into the other, for many random lists', () => {
    let seed = 7
    const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n
    for (let round = 0; round < 300; round++) {
      const list = () => Array.from({ length: random(14) }, () => 'abcd'[random(4)])
      const [before, after] = [list(), list()]
      const steps = diffSequence(before, after, x => x)
      expect(steps.flatMap(step => (step.side === 'added' ? [] : [step.before]))).toEqual(before)
      expect(steps.flatMap(step => (step.side === 'removed' ? [] : [step.after]))).toEqual(after)
    }
  })

  it('finds the shortest script', () => {
    const steps = diffSequence([...'abcabba'], [...'cbabac'], x => x)
    expect(steps.filter(step => step.side !== 'same')).toHaveLength(5)
  })

  it('gives up on unrelated long lists instead of freezing', () => {
    const before = Array.from({ length: 6000 }, (_, i) => `a${i}`)
    const after = Array.from({ length: 6000 }, (_, i) => `b${i}`)
    const start = performance.now()
    expect(diffSequence(before, after, x => x)).toHaveLength(12000)
    expect(performance.now() - start).toBeLessThan(3000)
  })
})

describe('diffWords', () => {
  it('marks the words that changed', () => {
    expect(words('Sessions SHALL expire after 30 minutes.', 'Sessions SHALL expire after 15 minutes.'))
      .toBe('Sessions SHALL expire after [-30-]{+15+} minutes.')
  })

  it('does not keep a lone short word between two changes', () => {
    expect(words('a red or blue flag', 'a green or yellow flag')).toBe('a [-red or blue-]{+green or yellow+} flag')
  })

  it('shows that a word became code', () => {
    expect(words('Run ready now', 'Run `ready` now')).toBe('Run [-ready-]{+ready+} now')
  })
})

describe('diffLines', () => {
  const diff = (before: string, after: string) => lines(diffLines(markdownLines(before), markdownLines(after)))

  it('pairs edited lines and shows new lines as a whole', () => {
    expect(diff(
      '- **WHEN** a clerk signs in\n- **THEN** the calendar opens',
      '- **WHEN** a clerk signs in\n- **AND** has two offices\n- **THEN** the week calendar opens',
    )).toEqual([
      'same: WHEN a clerk signs in',
      'added: {+AND+}{+ has two offices+}',
      'changed: THEN the {+week +}calendar opens',
    ])
  })

  it('does not mix lines that have little in common', () => {
    expect(diff('Boats leave at noon.', 'Every invoice needs a number.')).toEqual([
      'removed: [-Boats leave at noon.-]',
      'added: {+Every invoice needs a number.+}',
    ])
  })

  it('ignores wrapping and renumbering', () => {
    expect(diff('one two three\n\n1. a', 'one two\nthree\n\n2. a')).toEqual(['same: one two three', 'same: a'])
  })
})
