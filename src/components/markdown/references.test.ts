import type { Element, ElementContent, Root } from 'hast'
import { describe, expect, it } from 'vitest'
import { extractCandidateSymbols, rehypeReferences } from './references'

describe('extractCandidateSymbols', () => {
  it('extracts backticks, camel case, and snake case with stoplist filtering', () => {
    expect(extractCandidateSymbols('`lookup_symbols` DescriptionEditor useEffect do_thing ab_c')).toEqual([
      'lookup_symbols',
      'DescriptionEditor',
      'do_thing',
    ])
  })

  it('ignores plain words and all caps', () => {
    expect(extractCandidateSymbols('plain FOO bar')).toEqual([])
  })

  it('stays fast on a very long word, such as pasted encoded data', () => {
    const started = performance.now()
    expect(extractCandidateSymbols('a'.repeat(200_000))).toEqual([])
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('extracts a plain word only when it is inline code', () => {
    expect(extractCandidateSymbols('`parse` parse')).toEqual(['parse'])
  })
})

const text = (value: string): ElementContent => ({ type: 'text', value })
const el = (tagName: string, ...children: ElementContent[]): Element => ({ type: 'element', tagName, properties: {}, children })

/** Shows marked spans as {kind:value|text}. */
function marked(...children: ElementContent[]) {
  const tree: Root = { type: 'root', children }
  rehypeReferences()(tree)
  const show = (node: Root['children'][number]): string => {
    if (node.type === 'text') return node.value
    if (node.type !== 'element') return ''
    const inner = node.children.map(show).join('')
    const { dataIssue, dataSymbol } = node.properties
    if (dataIssue) return `{issue:${dataIssue}|${inner}}`
    if (dataSymbol) return `{symbol:${dataSymbol}|${inner}}`
    return `<${node.tagName}>${inner}</${node.tagName}>`
  }
  return tree.children.map(show).join('')
}

describe('rehypeReferences', () => {
  it('marks symbols without changing the text', () => {
    expect(marked(el('p', text('Call lookupSymbols, then parse_all.')))).toBe(
      '<p>Call {symbol:lookupSymbols|lookupSymbols}, then {symbol:parse_all|parse_all}.</p>',
    )
  })

  it('marks an inline code word, but plain words in a code block only when they look like symbols', () => {
    expect(marked(el('p', el('code', text('parse'))))).toBe('<p><code>{symbol:parse|parse}</code></p>')
    expect(marked(el('pre', el('code', text('parse fooBar'))))).toBe('<pre><code>parse {symbol:fooBar|fooBar}</code></pre>')
  })

  it('marks issue ids, including child ids, ids with hyphenated prefixes and picker references', () => {
    expect(marked(el('p', text('See demo-app-86e.1, then stop.')))).toBe('<p>See {issue:demo-app-86e.1|demo-app-86e.1}, then stop.</p>')
    expect(marked(el('p', text('After [BD-19c: Pick a rule].')))).toBe('<p>After {issue:BD-19c|Pick a rule}.</p>')
    expect(marked(el('p', el('code', text('BD-19c'))))).toBe('<p><code>{issue:BD-19c|BD-19c}</code></p>')
  })

  it('stays fast on a very long word, such as pasted encoded data', () => {
    const word = 'ab12'.repeat(50_000)
    const started = performance.now()
    expect(marked(el('p', text(word)))).toBe(`<p>${word}</p>`)
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('leaves links, paths and code blocks alone', () => {
    expect(marked(el('a', text('BD-19c lookupSymbols')))).toBe('<a>BD-19c lookupSymbols</a>')
    expect(marked(el('p', text('docs/BD-19c.md')))).toBe('<p>docs/BD-19c.md</p>')
    expect(marked(el('pre', el('code', text('git log BD-19c'))))).toBe('<pre><code>git log BD-19c</code></pre>')
  })
})
