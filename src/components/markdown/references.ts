// Finds issue ids and code symbols in rendered markdown.
// This only marks up the view. It never touches the stored text.
import type { Element, ElementContent, Parents, Root } from 'hast'

const SYMBOL_STOPLIST = new Set([
  'useEffect', 'useState', 'onClick', 'className', 'undefined', 'boolean',
  'string', 'number', 'return', 'import', 'export', 'default', 'const',
  'async', 'await', 'function', 'interface', 'props',
])

// These run on all text in a view, so none of them may slow down on a very long word such as
// pasted encoded data. Words are found first and then checked, which avoids nested repetition.
const WORD_RE = /\b[A-Za-z]\w*/g
const SOURCE_WORD_RE = /`([A-Za-z_]\w*)`|\b[A-Za-z]\w*/g
const CAMEL_RE = /^[A-Za-z][^a-z_]*[a-z][^A-Z_]*[A-Z][^_]*$/
const SNAKE_RE = /^[A-Za-z]+_\w/
const IDENTIFIER_RE = /^[A-Za-z_]\w*$/

const ISSUE_ID = String.raw`\b[A-Za-z]\w*(?:-\w+){0,15}-[a-z0-9]+(?:\.\d+)*`
/** `[id: title]`, as inserted by the issue picker, or a bare id. */
const ISSUE_RE = new RegExp(String.raw`\[(${ISSUE_ID}): ([^\[\]]+)\]|(${ISSUE_ID})(?![\w-]|\.\w)`, 'g')
const WHOLE_ISSUE_RE = new RegExp(`^${ISSUE_ID}$`)

function isSymbolCandidate(token: string) {
  return token.length >= 3 && !SYMBOL_STOPLIST.has(token) && !(token.includes('_') && token.length <= 4)
}

const looksLikeSymbol = (word: string) => (CAMEL_RE.test(word) || SNAKE_RE.test(word)) && isSymbolCandidate(word)

/** Names in markdown source that are worth looking up in the code index. */
export function extractCandidateSymbols(source: string): string[] {
  const names = new Set<string>()
  for (const [word, inCode] of source.matchAll(SOURCE_WORD_RE)) {
    if (inCode ? isSymbolCandidate(inCode) : looksLikeSymbol(word)) names.add(inCode ?? word)
  }
  return [...names]
}

type Mark = { start: number; end: number; node: Element }

function reference(kind: 'dataIssue' | 'dataSymbol', id: string, label = id): Element {
  return { type: 'element', tagName: 'span', properties: { [kind]: id }, children: [{ type: 'text', value: label }] }
}

function insertMarks(value: string, marks: Mark[]): ElementContent[] {
  const nodes: ElementContent[] = []
  let position = 0
  for (const { start, end, node } of marks) {
    if (start > position) nodes.push({ type: 'text', value: value.slice(position, start) })
    nodes.push(node)
    position = end
  }
  if (position < value.length) nodes.push({ type: 'text', value: value.slice(position) })
  return nodes
}

function issueMarks(value: string): Mark[] {
  const marks: Mark[] = []
  for (const match of value.matchAll(ISSUE_RE)) {
    const start = match.index
    const bare = match[3]
    if (bare && /[\w/.@-]/.test(value[start - 1] ?? '')) continue // part of a path, address or longer word
    marks.push({
      start,
      end: start + match[0].length,
      node: bare ? reference('dataIssue', bare) : reference('dataIssue', match[1], match[2]),
    })
  }
  return marks
}

function symbolMarks(value: string): Mark[] {
  return [...value.matchAll(WORD_RE)]
    .filter(match => looksLikeSymbol(match[0]))
    .map(match => ({ start: match.index, end: match.index + match[0].length, node: reference('dataSymbol', match[0]) }))
}

function markText(value: string, place: 'text' | 'inline-code' | 'code-block'): ElementContent[] {
  if (place === 'inline-code') {
    if (WHOLE_ISSUE_RE.test(value)) return [reference('dataIssue', value)]
    if (IDENTIFIER_RE.test(value) && isSymbolCandidate(value)) return [reference('dataSymbol', value)]
  }
  const withIssues = place === 'text' ? insertMarks(value, issueMarks(value)) : [{ type: 'text' as const, value }]
  return withIssues.flatMap(node => node.type === 'text' ? insertMarks(node.value, symbolMarks(node.value)) : [node])
}

function markChildren(parent: Parents, place: 'text' | 'inline-code' | 'code-block') {
  parent.children = parent.children.flatMap((child): ElementContent[] => {
    if (child.type === 'text') return markText(child.value, place)
    if (child.type === 'element' && child.tagName !== 'a') {
      const inside = child.tagName === 'pre' ? 'code-block' : child.tagName === 'code' && place === 'text' ? 'inline-code' : place
      markChildren(child, inside)
    }
    return child.type === 'doctype' ? [] : [child]
  })
}

/** Rehype plugin: wraps possible issue ids and symbols in spans that MarkdownView resolves. */
export function rehypeReferences() {
  return (tree: Root) => markChildren(tree, 'text')
}
