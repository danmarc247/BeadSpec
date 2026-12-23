/** Compares specs line by line, then word by word inside lines that changed. */
import type { SpecLine, Word, WordStyle } from './inline'

export type DiffSide = 'same' | 'added' | 'removed'
export interface DiffRun { side: DiffSide; text: string; style: WordStyle }
export interface DiffLine {
  /** `changed` lines hold runs of all sides. */
  side: DiffSide | 'changed'
  line: Omit<SpecLine, 'words'>
  runs: DiffRun[]
}

type Step<T> =
  | { side: 'same'; before: T; after: T }
  | { side: 'removed'; before: T }
  | { side: 'added'; after: T }

/** Above this many differences the middle is shown as replaced. Nobody can read a finer diff. */
const MAX_EDITS = 1500

/** Shortest edit script (Myers 1986). */
export function diffSequence<T>(before: readonly T[], after: readonly T[], key: (item: T) => string): Step<T>[] {
  const a = before.map(key)
  const b = after.map(key)
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }

  const same = (i: number, j: number): Step<T> => ({ side: 'same', before: before[i], after: after[j] })
  const steps: Step<T>[] = []
  for (let i = 0; i < start; i++) steps.push(same(i, i))
  for (const [side, i, j] of shortestEdit(a.slice(start, endA), b.slice(start, endB))) {
    if (side === 'same') steps.push(same(start + i, start + j))
    else steps.push(side === 'removed' ? { side, before: before[start + i] } : { side, after: after[start + j] })
  }
  for (let i = endA, j = endB; i < a.length; i++, j++) steps.push(same(i, j))
  return steps
}

type Edit = [side: DiffSide, i: number, j: number]

function shortestEdit(a: string[], b: string[]): Edit[] {
  const replaced = (): Edit[] => [
    ...a.map((_, i): Edit => ['removed', i, 0]),
    ...b.map((_, j): Edit => ['added', a.length, j]),
  ]
  if (a.length === 0 || b.length === 0) return replaced()

  const furthest = new Map<number, number>([[1, 0]])
  const trace: Map<number, number>[] = []
  const limit = Math.min(a.length + b.length, MAX_EDITS)
  for (let d = 0; d <= limit; d++) {
    trace.push(new Map(furthest))
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && (furthest.get(k - 1) ?? -1) < (furthest.get(k + 1) ?? -1))
      let x = down ? furthest.get(k + 1) ?? 0 : (furthest.get(k - 1) ?? 0) + 1
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++
      furthest.set(k, x)
      if (x >= a.length && x - k >= b.length) return walkBack(trace, a.length, b.length)
    }
  }
  return replaced()
}

function walkBack(trace: Map<number, number>[], endX: number, endY: number): Edit[] {
  const edits: Edit[] = []
  let [x, y] = [endX, endY]
  for (let d = trace.length - 1; d >= 0; d--) {
    const furthest = trace[d]
    const k = x - y
    const down = k === -d || (k !== d && (furthest.get(k - 1) ?? -1) < (furthest.get(k + 1) ?? -1))
    const fromX = d === 0 ? 0 : furthest.get(down ? k + 1 : k - 1) ?? 0
    const fromY = d === 0 ? 0 : fromX - (down ? k + 1 : k - 1)
    while (x > fromX && y > fromY) edits.push(['same', --x, --y])
    if (d === 0) break
    if (down) edits.push(['added', x, --y])
    else edits.push(['removed', --x, y])
  }
  return edits.reverse()
}

const wordKey = (word: Word) => `${word.style} ${/^\s+$/.test(word.text) ? ' ' : word.text}`
/** Indentation and item numbers do not count: renumbering a list changes no rule. */
const lineKey = (line: SpecLine) => [line.kind, line.keyword, ...line.words.map(wordKey)].join('\u0000')

const joinRuns = (words: { side: DiffSide; word: Word }[]): DiffRun[] => {
  const runs: DiffRun[] = []
  for (const { side, word } of words) {
    const last = runs[runs.length - 1]
    if (last && last.side === side && last.style === word.style) last.text += word.text
    else runs.push({ side, text: word.text, style: word.style })
  }
  return runs
}

const wholeLine = ({ words, ...line }: SpecLine, side: DiffSide): DiffLine =>
  ({ side, line, runs: joinRuns(words.map(word => ({ side, word }))) })

/** Lines of one version, in the form that a diff has. */
export const plainLines = (lines: SpecLine[]): DiffLine[] => lines.map(line => wholeLine(line, 'same'))

const letters = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '').length

/** Runs of a line that was edited. */
export function diffWords(before: Word[], after: Word[]): DiffRun[] {
  const result: { side: DiffSide; word: Word }[] = []
  let removed: Word[] = []
  let added: Word[] = []
  /** Unchanged words since the last change. */
  let between: Word[] = []
  const flush = () => {
    result.push(...removed.map(word => ({ side: 'removed' as const, word })), ...added.map(word => ({ side: 'added' as const, word })))
    result.push(...between.map(word => ({ side: 'same' as const, word })))
    removed = []
    added = []
    between = []
  }
  for (const step of diffSequence(before, after, wordKey)) {
    if (step.side === 'same') {
      between.push(step.after)
      continue
    }
    const changing = removed.length + added.length > 0
    // "old a new" reads better as one replacement than with a lone kept "a".
    if (changing && letters(between.map(word => word.text).join('')) < 4) {
      removed.push(...between)
      added.push(...between)
      between = []
    } else flush()
    if (step.side === 'removed') removed.push(step.before)
    else added.push(step.after)
  }
  flush()
  return joinRuns(result)
}

/** Share of words that two lines have in common, from 0 to 1. */
function similarity(a: SpecLine, b: SpecLine): number {
  if (a.kind !== b.kind || a.keyword !== b.keyword) return 0
  const counts = new Map<string, number>()
  const wordsOf = (line: SpecLine) => line.words.map(word => word.text.toLowerCase()).filter(letters)
  const [left, right] = [wordsOf(a), wordsOf(b)]
  for (const word of left) counts.set(word, (counts.get(word) ?? 0) + 1)
  let common = 0
  for (const word of right) {
    const count = counts.get(word) ?? 0
    if (count > 0) { common++; counts.set(word, count - 1) }
  }
  return left.length + right.length === 0 ? 0 : (2 * common) / (left.length + right.length)
}

const MIN_SIMILARITY = 0.4
const MAX_PAIRS = 4000

/** Pairs edited lines in order, so that the paired lines have as much in common as possible. */
function alignChanged(before: SpecLine[], after: SpecLine[]): DiffLine[] {
  const [n, m] = [before.length, after.length]
  const whole = () => [...before.map(line => wholeLine(line, 'removed')), ...after.map(line => wholeLine(line, 'added'))]
  if (n === 0 || m === 0 || n * m > MAX_PAIRS) return whole()

  const score = before.map(a => after.map(b => similarity(a, b)))
  const pairs = (i: number, j: number) => score[i][j] >= MIN_SIMILARITY
  const best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], pairs(i, j) ? score[i][j] + best[i + 1][j + 1] : 0)
    }
  }
  const result: DiffLine[] = []
  let [i, j] = [0, 0]
  while (i < n || j < m) {
    if (i < n && j < m && pairs(i, j) && best[i][j] === score[i][j] + best[i + 1][j + 1]) {
      const { words, ...line } = after[j]
      result.push({ side: 'changed', line, runs: diffWords(before[i].words, words) })
      i++
      j++
    } else if (i < n && (j === m || best[i][j] === best[i + 1][j])) result.push(wholeLine(before[i++], 'removed'))
    else result.push(wholeLine(after[j++], 'added'))
  }
  return result
}

export function diffLines(before: SpecLine[], after: SpecLine[]): DiffLine[] {
  const result: DiffLine[] = []
  let removed: SpecLine[] = []
  let added: SpecLine[] = []
  const flush = () => {
    result.push(...alignChanged(removed, added))
    removed = []
    added = []
  }
  for (const step of diffSequence(before, after, lineKey)) {
    if (step.side === 'removed') removed.push(step.before)
    else if (step.side === 'added') added.push(step.after)
    else {
      flush()
      result.push(wholeLine(step.after, 'same'))
    }
  }
  flush()
  return result
}
