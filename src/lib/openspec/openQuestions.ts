/** Finds the questions a proposal or design leaves open. */
import { fenceMask, splitLines } from './parseSpec'

export interface OpenQuestion {
  /** Document the question is in, from the project folder. */
  path: string
  /** Zero-based line. */
  line: number
  question: string
  /** The answer or decision written next to it, if any. */
  answer: string | null
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/
const QUESTIONS = /^(?:\d+[.)]?\s+)?(?:(?:open|unresolved|outstanding|remaining)\s+(?:questions?|issues|points)|questions)\b/i
const ITEM = /^([-*+]|\d+[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/
/** "None.", "None — …", "N/A", "No open questions." */
const NOTHING = /^[*_]*(?:none|n\/a|nothing|no (?:open|unresolved|outstanding) questions)\b/i
const ANSWER = /(?:\*\*|__|\()?\b(?:tentative(?:\s+(?:answer|decision))?|answer(?:ed)?|decision|decided|resolved|resolution|deferred|proposed answer)\b\s*(?:\*\*|__)?\s*[:—–-]\s*(?:\*\*|__)?\s*/i

function readQuestion(raw: string, done: boolean, at: Pick<OpenQuestion, 'path' | 'line'>): OpenQuestion | null {
  const text = raw.replace(/\s+/g, ' ').trim()
  if (!text || NOTHING.test(text)) return null
  const struck = /^~~(.+?)~~\s*(.*)$/.exec(text)
  if (struck) return { ...at, question: struck[1], answer: struck[2].replace(/^[\s:→—–-]+/, '') || 'Crossed out' }
  const arrow = /\s(?:→|->|=>)\s/.exec(text)
  const marker = ANSWER.exec(text)
  const cut = marker && marker.index > 0 ? marker : arrow
  if (cut) {
    const question = text.slice(0, cut.index).replace(/[\s(*_—–-]+$/, '')
    const closed = cut[0].startsWith('(')
    const answer = text.slice(cut.index + cut[0].length).replace(closed ? /\)\s*$/ : /$^/, '')
    if (question && answer) return { ...at, question: tidy(question), answer: answer.trim() }
  }
  return { ...at, question: tidy(text), answer: done ? 'Ticked off' : null }
}

/** Cutting off the answer can leave one end of a bold span behind. */
const tidy = (text: string) => ((text.match(/\*\*/g) ?? []).length % 2 ? text.replace(/\*\*/, '') : text)

export function findQuestions(path: string, text: string): OpenQuestion[] {
  const lines = splitLines(text)
  const fenced = fenceMask(lines)
  const found: OpenQuestion[] = []
  /** Level of the questions heading while inside its section. */
  let level = 0
  let block: { line: number; done: boolean; text: string } | null = null
  const close = () => {
    const question = block && readQuestion(block.text, block.done, { path, line: block.line })
    if (question) found.push(question)
    block = null
  }
  const read = (line: string, i: number) => {
    const heading = fenced[i] ? null : HEADING.exec(line)
    if (heading) {
      close()
      const depth = heading[1].length
      if (QUESTIONS.test(heading[2])) level = depth
      else if (depth <= level) level = 0
      // Each question may have its own heading, with the discussion below it.
      else if (level) block = { line: i, done: false, text: heading[2] }
      return
    }
    if (!level || fenced[i]) return
    const item = ITEM.exec(line)
    if (item) {
      close()
      block = { line: i, done: /x/i.test(item[2] ?? ''), text: item[3] }
    } else if (block) block.text += ` ${line.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, '')}`
    else if (line.trim()) block = { line: i, done: false, text: line.trim() }
  }
  lines.forEach(read)
  close()
  return found
}
