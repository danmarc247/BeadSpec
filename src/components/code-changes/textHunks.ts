import type { DiffHunk } from '../../bindings'
import { diffSequence } from '../../lib/openspec/diff'

const CONTEXT = 2

export const linesOf = (text: string | null) => (text === null || text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/))

/** The differences of two texts for `PatchView`. `null` stands for a file that does not exist. */
export function textHunks(before: string | null, after: string | null, { ignoreSpacing = false } = {}): DiffHunk[] {
  let [oldLine, newLine] = [0, 0]
  const lines = diffSequence(linesOf(before), linesOf(after), line => (ignoreSpacing ? line.trim() : line)).map(step => {
    if (step.side !== 'added') oldLine++
    if (step.side !== 'removed') newLine++
    return {
      kind: step.side === 'same' ? 'context' as const : step.side,
      old_line: step.side === 'added' ? null : oldLine, new_line: step.side === 'removed' ? null : newLine,
      text: step.side === 'removed' ? step.before : step.after, cut_chars: 0, no_newline: false,
    }
  })
  const changed = lines.flatMap((line, i) => (line.kind === 'context' || (ignoreSpacing && line.text.trim() === '') ? [] : [i]))
  const ranges: [number, number][] = []
  for (const at of changed) {
    const last = ranges[ranges.length - 1]
    const [from, to] = [Math.max(0, at - CONTEXT), Math.min(lines.length, at + CONTEXT + 1)]
    if (last && from <= last[1]) last[1] = to
    else ranges.push([from, to])
  }
  return ranges.map(([from, to]) => {
    const part = lines.slice(from, to)
    const first = (key: 'old_line' | 'new_line') => part.find(line => line[key] !== null)?.[key] ?? 1
    return { old_start: first('old_line'), new_start: first('new_line'), heading: '', lines: part }
  })
}
