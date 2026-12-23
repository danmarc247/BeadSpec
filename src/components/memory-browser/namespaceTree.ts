import { KEY_SEPARATOR, keyParts } from './parseMemoryKey'

export interface Namespace {
  /** The whole key prefix, such as `branch:main,worktree:harbor`. */
  path: string
  /** Its last part, which is what tells it apart from its neighbours. */
  name: string
  depth: number
  count: number
}

/** Every key prefix with the number of keys below it, each directly under its parent. */
export function buildNamespaceTree(keys: string[]): Namespace[] {
  const found = new Map<string, { parts: string[]; count: number }>()
  for (const key of keys) {
    const parts = keyParts(key)
    parts.forEach((_, i) => {
      const prefix = parts.slice(0, i + 1)
      const path = prefix.join(KEY_SEPARATOR)
      found.set(path, { parts: prefix, count: (found.get(path)?.count ?? 0) + 1 })
    })
  }
  return [...found]
    .sort(([, a], [, b]) => compareParts(a.parts, b.parts))
    .map(([path, { count, parts }]) => ({ path, count, name: parts[parts.length - 1], depth: parts.length - 1 }))
}

/** Compares part by part. Comparing whole paths can put `main-2` between `main` and its children. */
function compareParts(a: string[], b: string[]) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i].localeCompare(b[i]) || (a[i] < b[i] ? -1 : 1)
  }
  return a.length - b.length
}

/**
 * The notes below a key prefix. A single part that no key starts with, such as the issue in a
 * link from its page, finds the notes that have it anywhere.
 */
export function notesIn<Note>(notes: Note[], namespace: string, keyOf: (note: Note) => string): Note[] {
  const below = notes.filter(note =>
    `${keyParts(keyOf(note)).join(KEY_SEPARATOR)}${KEY_SEPARATOR}`.startsWith(`${namespace}${KEY_SEPARATOR}`))
  return below.length > 0 ? below : notes.filter(note => keyParts(keyOf(note)).includes(namespace))
}
