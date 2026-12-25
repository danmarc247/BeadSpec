// What the text of a session names, and how its parts are shown.

/** As in src-tauri/src/traceability: the letters, digits and joints that one ID is made of. */
const WORD = /[\p{L}\p{N}](?:[\p{L}\p{N}._-]*[\p{L}\p{N}])?/gu
/** A commit hash, shortened or whole. One without a letter and a digit is more likely a number or a word. */
const HASH = /\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/g
const MAX_HASHES = 50

/** The IDs among `ids` that are named as a whole, in the order of the text. */
export function issuesNamedIn(texts: readonly string[], ids: ReadonlySet<string>): string[] {
  const found = new Set<string>()
  for (const text of texts) for (const [word] of text.matchAll(WORD)) if (ids.has(word)) found.add(word)
  return [...found]
}

/** What may be a commit. Git has to confirm it. */
export function hashesIn(texts: readonly string[]): string[] {
  const found = new Set<string>()
  for (const text of texts) for (const [hash] of text.matchAll(HASH)) {
    if (found.size === MAX_HASHES) return [...found]
    found.add(hash)
  }
  return [...found]
}

export interface Piece { text: string; isMatch: boolean }

/** Splits an extract at the `**` that CASS puts around a match. A single `**` belongs to the text. */
export function markedPieces(snippet: string): Piece[] {
  return snippet.split(/\*\*(.+?)\*\*/s)
    .map((text, index) => ({ text, isMatch: index % 2 === 1 }))
    .filter(({ text }) => text !== '')
}

/** The last part of a folder, on any system. */
export const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path
