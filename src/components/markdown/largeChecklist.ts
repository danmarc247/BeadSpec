export interface ChecklistItem {
  checked: boolean
  indent: number
  text: string
  lineIndex: number
}

export type MarkdownChunk =
  | { kind: 'markdown'; text: string }
  | { kind: 'checklist'; items: ChecklistItem[] }

export const LARGE_CHECKLIST_THRESHOLD = 100

const FENCE_RE = /^\s*(`{3,}|~{3,})/
const CHECKBOX_RE = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/

/**
 * Splits markdown documents containing very large checklists (e.g. 2,000+ items) into
 * regular markdown chunks and virtualizable checklist chunks, while ignoring checkboxes
 * inside fenced code blocks. Returns `null` when below `threshold` so normal documents
 * render through the standard single-pass ReactMarkdown pipeline unchanged.
 */
export function splitLargeChecklist(
  source: string,
  threshold = LARGE_CHECKLIST_THRESHOLD,
): MarkdownChunk[] | null {
  const lines = source.split('\n')
  if (lines.length < threshold) return null

  let checkboxCount = 0
  let fenceChar: string | null = null
  let fenceLen = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = FENCE_RE.exec(line)
    if (fence) {
      const marker = fence[1]
      if (fenceChar === null) {
        fenceChar = marker[0]
        fenceLen = marker.length
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        fenceChar = null
        fenceLen = 0
      }
      continue
    }
    if (fenceChar === null && CHECKBOX_RE.test(line)) {
      checkboxCount++
    }
  }

  if (checkboxCount < threshold) return null

  const chunks: MarkdownChunk[] = []
  let mdLines: string[] = []
  let items: ChecklistItem[] = []
  fenceChar = null
  fenceLen = 0

  const flushMd = () => {
    if (mdLines.length > 0) {
      const text = mdLines.join('\n')
      if (text.trim().length > 0) chunks.push({ kind: 'markdown', text })
      mdLines = []
    }
  }

  const flushChecklist = () => {
    if (items.length > 0) {
      chunks.push({ kind: 'checklist', items })
      items = []
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = FENCE_RE.exec(line)
    if (fence) {
      const marker = fence[1]
      if (fenceChar === null) {
        flushChecklist()
        fenceChar = marker[0]
        fenceLen = marker.length
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        fenceChar = null
        fenceLen = 0
      }
      mdLines.push(line)
      continue
    }

    if (fenceChar === null) {
      const match = CHECKBOX_RE.exec(line)
      if (match) {
        flushMd()
        const rawIndent = match[1].replace(/\t/g, '  ').length
        items.push({
          checked: match[2].toLowerCase() === 'x',
          indent: Math.floor(rawIndent / 2),
          text: match[3],
          lineIndex: i,
        })
        continue
      }
    }

    flushChecklist()
    mdLines.push(line)
  }

  flushChecklist()
  flushMd()
  return chunks
}
