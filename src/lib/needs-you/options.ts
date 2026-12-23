export interface AnswerOption {
  label: string
  /** What the option means, when the author explained it. */
  detail?: string
}

const HEADING = /^\s{0,3}(?:#{1,6}\s+)?(?:\*\*|__)?(?:options|choices|alternatives)(?:\*\*|__)?\s*:?\s*(?:\*\*|__)?\s*$/i
const ENTRY = /^\s{0,3}(?:[-*+]|\d{1,2}[.)]|[A-Za-z][.)])\s+(\S.*)$/
const FENCE = /^\s{0,3}(?:```|~~~)/
const MIN_OPTIONS = 2
/** More than this is a list of something else. */
const MAX_OPTIONS = 9
const MAX_LABEL = 160

const plain = (text: string) => text.replace(/\*\*|__|`/g, '').trim()

function toOption(text: string): AnswerOption {
  const marked = /^(?:\*\*|__)(.+?)(?:\*\*|__)\s*(?:[-–—:]\s*)?(.*)$/s.exec(text)
  if (!marked) return { label: plain(text) }
  const label = plain(marked[1]).replace(/:$/, '')
  const detail = plain(marked[2])
  return detail ? { label, detail } : { label }
}

/**
 * The options of a question, but only if it lists them clearly: a line that says "Options" and
 * nothing else, and a list right below it. Anything else returns null and stays text, because
 * a wrong guess would put words into somebody's mouth.
 */
export function parseOptions(text: string | null): AnswerOption[] | null {
  if (!text) return null
  const lines = text.split(/\r?\n/)
  let fenced = false
  const headings = lines.flatMap((line, index) => {
    if (FENCE.test(line)) fenced = !fenced
    return !fenced && HEADING.test(line) ? [index] : []
  })
  if (headings.length !== 1) return null

  const entries: string[] = []
  let indent = 0
  let afterBlank = true
  for (const line of lines.slice(headings[0] + 1)) {
    if (!line.trim()) {
      afterBlank = true
      continue
    }
    const entry = ENTRY.exec(line)
    const depth = line.search(/\S/)
    if (entries.length === 0) indent = depth
    if (entry && depth >= indent + 2) entries[entries.length - 1] += ` ${entry[1]}`
    else if (entry) entries.push(entry[1])
    else if (entries.length > 0 && (/^\s{2,}/.test(line) || !afterBlank)) {
      // More about the entry above.
      entries[entries.length - 1] += ` ${line.trim()}`
    } else break
    afterBlank = false
  }

  const options = entries.map(toOption)
  const labels = new Set(options.map(option => option.label.toLowerCase()))
  const isClear = options.length >= MIN_OPTIONS && options.length <= MAX_OPTIONS
    && labels.size === options.length
    && options.every(option => option.label.length > 0 && option.label.length <= MAX_LABEL)
  return isClear ? options : null
}
