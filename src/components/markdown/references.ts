// Finds issue ids and code symbols in rendered markdown.
// This only marks up the view. It never touches the stored text.
import type { Element, ElementContent, Parents, Root } from 'hast'

const SYMBOL_STOPLIST = new Set([
  'useEffect', 'useState', 'onClick', 'className', 'undefined', 'boolean',
  'string', 'number', 'return', 'import', 'export', 'default', 'const',
  'async', 'await', 'function', 'interface', 'props',
])

const CAMEL_OR_SNAKE = String.raw`\b[A-Za-z][A-Za-z0-9]*[a-z][A-Za-z0-9]*[A-Z][A-Za-z0-9]*\b|\b[A-Za-z]+_[A-Za-z0-9_]+\b`
const SYMBOL_RE = new RegExp(CAMEL_OR_SNAKE, 'g')
const SOURCE_SYMBOL_RE = new RegExp('`([A-Za-z_]\\w*)`|' + CAMEL_OR_SNAKE, 'g')
const IDENTIFIER_RE = /^[A-Za-z_]\w*$/

const ISSUE_ID = String.raw`[A-Za-z][A-Za-z0-9_]*(?:-[A-Za-z0-9_]+)*-[a-z0-9]+(?:\.\d+)*`
/** `[id: title]`, as inserted by the issue picker, or a bare id. */
const ISSUE_RE = new RegExp(String.raw`\[(${ISSUE_ID}): ([^\[\]]+)\]|(${ISSUE_ID})(?![\w-]|\.\w)`, 'g')
const WHOLE_ISSUE_RE = new RegExp(`^${ISSUE_ID}$`)

function isSymbolCandidate(token: string) {
  return token.length >= 3 && !SYMBOL_STOPLIST.has(token) && !(token.includes('_') && token.length <= 4)
}

/** Names in markdown source that are worth looking up in the code index. */
export function extractCandidateSymbols(source: string): string[] {
  const names = new Set<string>()
  for (const match of source.matchAll(SOURCE_SYMBOL_RE)) {
    const token = match[1] ?? match[0]
    if (isSymbolCandidate(token)) names.add(token)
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
  return [...value.matchAll(SYMBOL_RE)]
    .filter(match => isSymbolCandidate(match[0]))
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
