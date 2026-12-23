import type { MemoryEntry } from '../../bindings'
import { KEY_SEPARATOR, keyParts, keyWithoutGit, parseMemoryKey } from './parseMemoryKey'

/** A note in words. Ruflo itself knows only its key. */
export interface NoteRow {
  entry: MemoryEntry
  /** The key as it may be shown: without Git details when those are hidden. */
  key: string
  /** The `type` in the key, or ''. */
  kind: string
  /** What kind of note it is, and what tells it apart from others of its kind. */
  title: string
  /** The first line of the text, once it is known. */
  line?: string
  /** `issue:<id>`, `openspec:<slug>`, or '' for a note about neither. */
  about: string
  /** The issue or plan by name. */
  subject: string | null
  issue?: string
  plan?: string
  project?: string
  branch?: string
  outcome?: string
  /** Milliseconds, or null when nobody noted a date. */
  at: number | null
  search: string
}

const KINDS: ReadonlyMap<string, string> = new Map([
  ['trajectory', 'Work log'],
  ['validate-history', 'Check of the plan'],
])

/** `add-berth-reservations` as "Add berth reservations". */
function inWords(name: string): string {
  const words = name.replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export const kindLabel = (kind: string) => KINDS.get(kind) ?? inWords(kind)

/** Identifies a note: the same key can be in several namespaces. */
export const noteId = ({ namespace, key }: { namespace: string; key: string }) => `${namespace} ${key}`

/** The kind, and every part of the key that has no place of its own. */
export function noteLabel(key: string): string {
  const { type, rest } = parseMemoryKey(key)
  const others = [
    ...Object.entries(rest).filter(([name]) => name !== 'ts').map(([name, value]) => `${name} ${value}`),
    ...keyParts(key).filter(part => part.trim() !== '' && part.indexOf(':') <= 0),
  ].join(', ')
  if (!type) return others || 'Note'
  return others ? `${kindLabel(type)}: ${others}` : kindLabel(type)
}

/** Keys hold seconds or milliseconds. Seconds stay below this until the year 5138. */
const FIRST_MILLISECONDS = 100_000_000_000

export function readNote(entry: MemoryEntry, issueTitles: ReadonlyMap<string, string>, gitViews: boolean, line?: string): NoteRow {
  const key = gitViews ? entry.key : keyWithoutGit(entry.key)
  const { type = '', issue, openspec: plan, repo: project, branch, outcome, ts } = parseMemoryKey(key)
  const subject = issue ? issueTitles.get(issue) ?? issue : plan ? inWords(plan) : null
  const title = noteLabel(entry.key)
  return {
    entry, key, kind: type, title, line, subject, issue, plan, project, branch, outcome,
    about: issue ? `issue:${issue}` : plan ? `openspec:${plan}` : '',
    at: entry.updated_at ?? (ts === undefined ? null : ts < FIRST_MILLISECONDS ? ts * 1000 : ts),
    search: [title, line, subject, key].filter(Boolean).join('\n'),
  }
}

export interface NoteGroup {
  about: string
  notes: NoteRow[]
}

/** Notes about the same issue or plan together. Keeps the given order, so the first group has the first note. */
export function groupNotes(rows: readonly NoteRow[]): NoteGroup[] {
  const groups = new Map<string, NoteRow[]>()
  for (const row of rows) {
    const group = groups.get(row.about)
    if (group) group.push(row)
    else groups.set(row.about, [row])
  }
  return [...groups].map(([about, notes]) => ({ about, notes }))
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
