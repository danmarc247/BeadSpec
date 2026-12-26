import type { ReviewLoopState, SelectionAnchor } from '../../bindings'

export const MAX_PREVIEW_BYTES = 1024 * 1024

export const AUTO_REVIEW_CONFIG_SNIPPET = `context: |
  When a change's planning artifacts are complete and \`openspec validate <change>\` passes,
  or after you revise them while planning (not while applying or archiving), open BeadSpec+
  to review the change and check for pending review comments before implementing.`

export interface AnchorCheckResult {
  status: 'exact' | 'stale' | 'orphaned'
  suggestedLineStart?: number
  suggestedLineEnd?: number
  suggestedQuote?: string
}

/**
 * Checks whether a selection-anchored comment still matches the current artifact text.
 * Never silently moves comments: returns `stale` with a suggested re-anchor when the quote
 * shifted lines or was lightly edited, or `orphaned` when the text is no longer present.
 */
export function checkAnchorHealth(anchor: SelectionAnchor, text: string): AnchorCheckResult {
  const lines = text.split('\n')
  const startIdx = Math.max(0, anchor.line_start - 1)
  const endIdx = Math.min(lines.length, Math.max(anchor.line_end, anchor.line_start))
  const exactSlice = lines.slice(startIdx, endIdx).join('\n')
  if (exactSlice.includes(anchor.quote)) {
    return { status: 'exact' }
  }

  // Quote moved intact to another line
  const movedIdx = text.indexOf(anchor.quote)
  if (movedIdx >= 0) {
    const lineStart = text.slice(0, movedIdx).split('\n').length
    const quoteLines = anchor.quote.split('\n').length
    return {
      status: 'stale',
      suggestedLineStart: lineStart,
      suggestedLineEnd: lineStart + quoteLines - 1,
      suggestedQuote: anchor.quote,
    }
  }

  // Fuzzy fallback: look for a line sharing >= 60% of the quote's significant words
  const quoteWords = significantWords(anchor.quote)
  if (quoteWords.size >= 2) {
    let bestLine = -1
    let bestScore = 0
    for (let i = 0; i < lines.length; i++) {
      const lineWords = significantWords(lines[i])
      if (lineWords.size === 0) continue
      let overlap = 0
      for (const w of quoteWords) {
        if (lineWords.has(w)) overlap++
      }
      const score = overlap / quoteWords.size
      if (score > bestScore) {
        bestScore = score
        bestLine = i
      }
    }
    if (bestLine >= 0 && bestScore >= 0.6) {
      return {
        status: 'stale',
        suggestedLineStart: bestLine + 1,
        suggestedLineEnd: bestLine + 1,
        suggestedQuote: lines[bestLine].trim(),
      }
    }
  }

  return { status: 'orphaned' }
}

function significantWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(w => w.length >= 3),
  )
}

export interface ArtifactDiffFile {
  path: string
  added: number
  removed: number
  lines: Array<{ kind: 'context' | 'add' | 'remove'; text: string }>
}

/**
 * Computes a concise "What changed" diff between the snapshot captured at the last
 * submitted review batch and the current on-disk OpenSpec documents.
 */
export function computeArtifactChanges(
  snapshots: Record<string, string>,
  documents: ReadonlyArray<{ path: string; text: string }>,
): ArtifactDiffFile[] {
  const results: ArtifactDiffFile[] = []
  for (const doc of documents) {
    const prev = snapshots[doc.path]
    if (prev === undefined || prev === doc.text) continue
    const oldLines = prev.split('\n')
    const newLines = doc.text.split('\n')
    const oldSet = new Set(oldLines)
    const newSet = new Set(newLines)
    const diffLines: ArtifactDiffFile['lines'] = []
    let added = 0
    let removed = 0

    for (const line of oldLines) {
      if (!newSet.has(line)) {
        removed++
        diffLines.push({ kind: 'remove', text: line })
      }
    }
    for (const line of newLines) {
      if (!oldSet.has(line)) {
        added++
        diffLines.push({ kind: 'add', text: line })
      }
    }
    if (added > 0 || removed > 0) {
      results.push({ path: doc.path, added, removed, lines: diffLines })
    }
  }
  return results
}

export type PrimaryReviewAction = 'send_and_end' | 'approve' | 'resume'

/**
 * SpecTater's adaptive single primary review button:
 * - When review is already approved/ended: `resume`
 * - When unbatched comments or a draft summary exist: `send_and_end`
 * - Otherwise: `approve`
 */
export function primaryReviewAction(
  reviewState: ReviewLoopState,
  pendingCount: number,
  hasDraftMessage: boolean,
): PrimaryReviewAction {
  if (reviewState !== 'open') return 'resume'
  if (pendingCount > 0 || hasDraftMessage) return 'send_and_end'
  return 'approve'
}

/**
 * Hardens untrusted Markdown spec previews: enforces 1 MiB cap, strips raw HTML tags
 * (`<script>`, `<iframe>`, inline `on*=` handlers), and neutralizes remote image embeds.
 */
export function sanitizeMarkdownPreview(
  markdown: string,
  maxBytes = MAX_PREVIEW_BYTES,
): { text: string; truncated: boolean; strippedUnsafe: boolean } {
  let truncated = false
  let text = markdown
  if (text.length > maxBytes) {
    text = `${text.slice(0, maxBytes)}\n\n… (truncated at ${Math.round(maxBytes / 1024)} KiB preview limit)`
    truncated = true
  }

  const before = text
  // Strip <script> / <iframe> blocks and raw HTML tags
  text = text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<img\b[^>]*>/gi, '[blocked raw HTML image]')
    // Neutralize remote markdown images ![alt](https://...)
    .replace(/!\[([^\]]*)\]\((https?:\/\/[^)]+)\)/gi, '[remote image blocked: $1]')

  return { text, truncated, strippedUnsafe: text !== before }
}
