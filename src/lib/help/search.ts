import { SHORTCUTS, type ShortcutId } from '../shortcuts'
import { productsFor, wordingFor, type HelpAudience, type TermEntry, type TopicEntry } from './index'

export type HelpHit =
  | ({ kind: 'topic' } & TopicEntry)
  | ({ kind: 'term' } & TermEntry)
  | { kind: 'shortcut'; id: ShortcutId }

export interface HelpSearch {
  hits: HelpHit[]
  /** False when nothing holds every word and these are only the closest ones. */
  exact: boolean
}

interface Entry { hit: HelpHit; title: string; words: string; body: string; phrases: string[] }

/** Lower case, without accents and punctuation around words, so that a pasted message can match. */
function normalise(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .split(/[^\p{L}\p{N}.-]+/u).map(word => word.replace(/^[.-]+|[.-]+$/g, '')).filter(Boolean).join(' ')
}

function buildIndex(audience: HelpAudience): Entry[] {
  const topics = productsFor(audience).flatMap(product => [
    ...product.topics.map((topic): Entry => ({
      hit: { kind: 'topic', topic, product },
      title: normalise(topic.title),
      words: normalise([product.name, ...(topic.keywords ?? [])].join(' ')),
      body: normalise([
        wordingFor(topic.text, audience),
        ...(audience === 'developer' ? (topic.commands ?? []).flatMap(({ command, does }) => [command, does]) : []),
      ].join(' ')),
      phrases: (topic.keywords ?? []).map(normalise).filter(keyword => keyword.includes(' ')),
    })),
    ...product.terms.map((term): Entry => ({
      hit: { kind: 'term', term, product },
      title: normalise(term.term),
      words: normalise((term.also ?? []).join(' ')),
      body: normalise(wordingFor(term.meaning, audience)),
      phrases: [],
    })),
  ])
  const shortcuts = (Object.keys(SHORTCUTS) as ShortcutId[]).map((id): Entry => ({
    hit: { kind: 'shortcut', id }, title: normalise(SHORTCUTS[id].description), words: 'keyboard shortcut key', body: '', phrases: [],
  }))
  return [...topics, ...shortcuts]
}

const indexes = new Map<HelpAudience, Entry[]>()

function indexFor(audience: HelpAudience): Entry[] {
  let index = indexes.get(audience)
  if (!index) indexes.set(audience, index = buildIndex(audience))
  return index
}

const startsWord = (text: string, word: string) => ` ${text}`.includes(` ${word}`)

function scoreWord(entry: Entry, word: string): number {
  if (` ${entry.title} `.includes(` ${word} `)) return 9
  if (startsWord(entry.title, word)) return 8
  if (startsWord(entry.words, word)) return 5
  // Short pieces inside other words are noise: "rig" in "right".
  if (word.length > 3 && entry.title.includes(word)) return 4
  if (startsWord(entry.body, word)) return 2
  return 0
}

/** Words that say nothing about the subject of a question. */
const FILLER = new Set(['a', 'an', 'the', 'is', 'are', 'do', 'does', 'i', 'my', 'to', 'of', 'in', 'on', 'it', 'how', 'what', 'why', 'can', 'and', 'for', 'be'])

/** Topics, words and shortcuts that hold every word of the query, best first. */
export function searchHelp(query: string, audience: HelpAudience): HelpSearch {
  const all = [...new Set(normalise(query).split(' ').filter(Boolean))]
  const useful = all.filter(word => !FILLER.has(word))
  const words = useful.length > 0 ? useful : all
  if (words.length === 0) return { hits: [], exact: true }

  const phrase = normalise(query)
  const scored = indexFor(audience).map(entry => {
    const scores = words.map(word => scoreWord(entry, word))
    const found = scores.filter(score => score > 0).length
    let score = scores.reduce((sum, value) => sum + value, 0)
    if (entry.title === phrase) score += 20
    else if (entry.title.startsWith(phrase)) score += 6
    // Somebody who pastes an error message wants the error topic.
    const quoted = words.length > 1 && entry.phrases.some(known => known.includes(phrase) || phrase.includes(known))
    if (quoted) score += 12
    if (entry.hit.kind === 'topic') score += 1
    return { hit: entry.hit, found, score, quoted }
  })
  const best = (rows: typeof scored) => rows.sort((a, b) => b.score - a.score).map(row => row.hit)

  const exact = scored.filter(row => row.found === words.length)
  if (exact.length > 0 || words.length < 3) return { hits: best(exact), exact: true }
  // Long input is often a pasted message, with names and numbers that no topic can know.
  const needed = Math.max(2, Math.ceil(words.length * 0.4))
  const close = scored.filter(row => row.quoted || row.found >= needed)
    .sort((a, b) => Number(b.quoted) - Number(a.quoted) || b.found - a.found || b.score - a.score)
  return { hits: close.slice(0, 5).map(row => row.hit), exact: false }
}
