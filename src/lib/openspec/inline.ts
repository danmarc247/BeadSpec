/** Splits Markdown into display lines of styled words, the unit the diff compares. */
import { splitLines, type Requirement, type Scenario, type StepKeyword } from './parseSpec'

export type WordStyle = 'plain' | 'strong' | 'em' | 'code'
export interface Word { text: string; style: WordStyle }

export type LineKind = 'text' | 'bullet' | 'code'
export interface SpecLine {
  kind: LineKind
  /** Bullet depth, 0 for the outermost. */
  depth: number
  /** The step word of an example line. */
  keyword: StepKeyword | null
  /** `1.` for a numbered item. */
  marker: string | null
  words: Word[]
}

const SPAN = /(`+)(.+?)\1(?!`)|\*\*(?=\S)(.+?)\*\*|__(?=\S)(.+?)__(?![\p{L}\p{N}])|\*(?=[^\s*])(.+?)\*|(?<![\p{L}\p{N}_])_(?=[^\s_])(.+?)_(?![\p{L}\p{N}])/gu
const WORD = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu

const words = (text: string, style: WordStyle): Word[] => (text.match(WORD) ?? []).map(word => ({ text: word, style }))

export function inlineWords(markdown: string): Word[] {
  const result: Word[] = []
  let end = 0
  for (const match of markdown.matchAll(SPAN)) {
    result.push(...words(markdown.slice(end, match.index), 'plain'))
    const [all, ticks, code, bold, bold2, italic, italic2] = match
    if (ticks) result.push(...words(code, 'code'))
    else if (bold ?? bold2) result.push(...words(bold ?? bold2, 'strong'))
    else result.push(...words(italic ?? italic2, 'em'))
    end = match.index + all.length
  }
  result.push(...words(markdown.slice(end), 'plain'))
  return result
}

const LIST_ITEM = /^(\s*)(?:[-*+]|(\d+[.)]))\s+(.*)$/

/** Joins hard-wrapped lines, so that wrapping a paragraph differently is not a change. */
export function markdownLines(markdown: string): SpecLine[] {
  const blocks: (Omit<SpecLine, 'words'> & { text: string })[] = []
  /** Whether the next line continues the last block. */
  let open = false
  let fence: string | null = null
  const code = (text: string) => {
    blocks.push({ kind: 'code', depth: 0, keyword: null, marker: null, text })
    open = false
  }
  for (const raw of splitLines(markdown)) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(raw)?.[1]
    if (mark && (fence === null || mark.startsWith(fence))) {
      fence = fence === null ? mark : null
      open = false
      continue
    }
    const item = LIST_ITEM.exec(raw)
    if (fence !== null || /^\s*\|/.test(raw)) code(raw)
    else if (!raw.trim()) open = false
    else if (item) {
      const depth = Math.min(4, Math.floor(item[1].replace(/\t/g, '  ').length / 2))
      blocks.push({ kind: 'bullet', depth, keyword: null, marker: item[2] ?? null, text: item[3] })
      open = true
    } else if (open) blocks[blocks.length - 1].text += ` ${raw.trim()}`
    else {
      blocks.push({ kind: 'text', depth: 0, keyword: null, marker: null, text: raw.trim() })
      open = true
    }
  }
  return blocks.map(({ text, ...line }) => ({ ...line, words: line.kind === 'code' ? words(text, 'plain') : inlineWords(text) }))
}

export const ruleLines = (requirement: Requirement) => markdownLines(requirement.rule)

export const scenarioLines = (scenario: Scenario): SpecLine[] =>
  scenario.lines.map(({ keyword, text }) => ({ kind: 'text', depth: 0, keyword, marker: null, words: inlineWords(text) }))
