import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CITY_TABS } from '../../components/gas-city/tabs'
import { ALL_VIEWS } from '../../components/layout/viewSelection'
import { SHORTCUTS } from '../shortcuts'
import { CITY_TAB_TOPICS, VIEW_TOPICS } from './context'
import { HELP_PRODUCTS, findTopic, productsFor, termsFor, wordingFor, type HelpCommand, type HelpTopic } from './index'

interface Recorded { version: string; options: Record<string, string[]> }
const recorded = JSON.parse(readFileSync(join(process.cwd(), 'src/lib/help/__fixtures__/cli.json'), 'utf8')) as Record<string, Recorded>

const TOOL: Partial<Record<string, string>> = { beads: 'bd', openspec: 'openspec', 'gas-city': 'gc', gitnexus: 'gitnexus' }
const AUDIENCES = ['manager', 'developer'] as const
const topics = HELP_PRODUCTS.flatMap(product => product.topics.map(topic => ({ product, topic })))
const textsOf = (topic: HelpTopic) => AUDIENCES.map(audience => wordingFor(topic.text, audience))

/** Why a command line does not fit the recorded `--help`, or null. */
function problemWith(line: string): string | null {
  const [tool, ...rest] = line.split(/\s+/)
  const { options } = recorded[tool]
  const words = rest.filter(part => /^[a-z][\w-]*$/.test(part))
  const command = [words.slice(0, 2).join(' '), words[0]].find(name => name in options)
  if (!command) return `${line}: "${tool} ${words.slice(0, 2).join(' ')}" is not recorded`
  const unknown = rest.filter(part => part.startsWith('--')).filter(flag => !options[command].includes(flag))
  return unknown.length ? `${line}: no option ${unknown.join(', ')}` : null
}

describe('help content', () => {
  it('gives every topic and word a unique id', () => {
    const ids = topics.map(({ topic }) => topic.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const { product, topic } of topics) expect(topic.id.startsWith(`${product.id}.`), topic.id).toBe(true)
    const terms = termsFor('developer').map(({ term }) => term.term.toLowerCase())
    expect(terms.filter((term, i) => terms.indexOf(term) !== i)).toEqual([])
  })

  it('has no dead links between topics', () => {
    const ids = new Set<string>(topics.map(({ topic }) => topic.id))
    const dead = topics.flatMap(({ topic }) => (topic.related ?? []).filter(id => !ids.has(id) || id === topic.id).map(id => `${topic.id} -> ${id}`))
    expect(dead).toEqual([])
  })

  it('has wording for both readers, short enough to read next to the work', () => {
    for (const { topic } of topics) {
      for (const text of textsOf(topic)) {
        expect(text.trim().length, topic.id).toBeGreaterThan(60)
        expect(text.split(/\s+/).length, topic.id).toBeLessThan(150)
      }
    }
    for (const { term } of termsFor('developer')) {
      for (const audience of AUDIENCES) expect(wordingFor(term.meaning, audience).trim(), term.id).not.toBe('')
    }
  })

  it('names only shortcuts that exist', () => {
    for (const { topic } of topics) for (const id of topic.shortcuts ?? []) expect(SHORTCUTS[id], `${topic.id}: ${id}`).toBeDefined()
  })

  it('shows only commands and options that the recorded tools have', () => {
    const inText = topics.flatMap(({ topic }) => textsOf(topic).flatMap(text =>
      [...text.matchAll(/`((?:bd|openspec|gc|gitnexus) [^`]+)`/g)].map(match => match[1])))
    const listed = topics.flatMap(({ topic }) => (topic.commands ?? []).map((entry: HelpCommand) => entry.command))
    expect(listed.length).toBeGreaterThan(40)
    expect([...listed, ...inText].map(problemWith).filter(Boolean)).toEqual([])
    // The check itself must be able to fail.
    expect(problemWith('bd ready --nonsense')).toContain('--nonsense')
    expect(problemWith('gc teleport now')).toContain('not recorded')
  })

  it('was checked against the recorded versions, with date, licence and source', () => {
    for (const product of HELP_PRODUCTS) {
      const tool = TOOL[product.id]
      expect(product.checked.version, product.id).toBe(tool ? recorded[tool].version : null)
      expect(product.checked.date).toMatch(/^\d{4}-\d\d-\d\d$/)
      expect(product.licence).not.toBe('')
      for (const source of [product.source, ...product.topics.flatMap(topic => topic.source ?? [])]) {
        expect(new URL(source.url).protocol, source.url).toBe('https:')
        expect(source.label).not.toBe('')
      }
    }
  })

  it('keeps code topics away from managers', () => {
    expect(productsFor('manager').map(product => product.id)).toEqual(['beadspec', 'beads', 'openspec', 'gas-city'])
    expect(findTopic('gitnexus.what', 'manager')).toBeUndefined()
    expect(findTopic('gitnexus.what', 'developer')).toBeDefined()
    expect(findTopic('beads.no-such-topic', 'developer')).toBeUndefined()
    const texts = productsFor('manager').flatMap(product => [
      wordingFor(product.summary, 'manager'),
      ...product.topics.flatMap(topic => [topic.title, wordingFor(topic.text, 'manager')]),
      ...product.terms.map(term => wordingFor(term.meaning, 'manager')),
    ])
    expect(texts.filter(text => /gitnexus|worktree|pull request|branch|\bdiff\b/i.test(text))).toEqual([])
  })

  it('has a topic for every view and every Gas City tab', () => {
    for (const view of ALL_VIEWS) expect(findTopic(VIEW_TOPICS[view.id], 'developer'), view.id).toBeDefined()
    for (const tab of CITY_TABS) expect(findTopic(CITY_TAB_TOPICS[tab.id] ?? '', 'manager'), tab.id).toBeDefined()
  })

  it('uses only plain Markdown that needs no network', () => {
    for (const { topic } of topics) for (const text of textsOf(topic)) expect(text, topic.id).not.toMatch(/!\[|<\w+[^>]*>.*<\/|https?:/)
  })
})
