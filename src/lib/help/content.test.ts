import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CITY_TABS } from '../../components/gas-city/tabs'
import { ALL_VIEWS } from '../../components/layout/viewSelection'
import { ENVIRONMENTS } from '../agentEnvironments/facts'
import { openAction } from '../agentEnvironments/open'
import { guideLink } from '../guideLink'
import { SHORTCUTS } from '../shortcuts'
import { commandsIn, problemWith, recordedCli } from './__fixtures__/recordedCli'
import { CITY_TAB_TOPICS, VIEW_TOPICS } from './context'
import { HELP_PRODUCTS, HELP_TOPICS_META, findTopic, findTopicMeta, productsFor, termsFor, wordingFor, type HelpCommand, type HelpTopic } from './index'

const TOOL: Partial<Record<string, string>> = { beads: 'bd', openspec: 'openspec', 'gas-city': 'gc', gitnexus: 'gitnexus' }
const AUDIENCES = ['manager', 'developer'] as const
const topics = HELP_PRODUCTS.flatMap(product => product.topics.map(topic => ({ product, topic })))
const textsOf = (topic: HelpTopic) => AUDIENCES.map(audience => wordingFor(topic.text, audience))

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

  it('links to pages of the guide that exist in this repository', () => {
    const links = [guideLink('mcp-server'), ...topics.flatMap(({ product, topic }) => [product.source.url, topic.source?.url])]
      .filter(url => url?.includes('BeadSpecPlus'))
    const start = 'https://github.com/danmarc247/BeadSpecPlus/blob/main/'
    expect(links.length).toBeGreaterThan(10)
    expect(links.filter(url => !url?.startsWith(start) || !existsSync(url.slice(start.length)))).toEqual([])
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

  it('says which agent environments cannot be opened', () => {
    const context = { project: '/work/app', prompt: 'Hello', repository: null, assignee: 'opencode:ses_1', issue: 'h-1' }
    const closed = ENVIRONMENTS.filter(({ products }) => products.every(product => openAction(product, context) === null))
    expect(closed.map(({ name }) => name)).toEqual(['Paradev'])
    const topic = topics.find(({ topic }) => topic.id === 'beadspec.agent-environments')!.topic
    for (const text of textsOf(topic)) for (const { name } of closed) expect(text).toContain(`${name} cannot be opened from BeadSpec+`)
  })

  it('names only shortcuts that exist', () => {
    for (const { topic } of topics) for (const id of topic.shortcuts ?? []) expect(SHORTCUTS[id], `${topic.id}: ${id}`).toBeDefined()
  })

  it('shows only commands and options that the recorded tools have', () => {
    const inText = topics.flatMap(({ topic }) => textsOf(topic).flatMap(commandsIn))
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
      expect(product.checked.version, product.id).toBe(tool ? recordedCli[tool].version : null)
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

  it('keeps lightweight topic metadata in exact sync with help prose', () => {
    const expected = topics.map(({ product, topic }) => ({
      id: topic.id,
      title: topic.title,
      product: product.id,
      developerOnly: Boolean(product.developerOnly),
    }))
    const actual = HELP_TOPICS_META.map(meta => ({
      id: meta.id,
      title: meta.title,
      product: meta.product,
      developerOnly: Boolean('developerOnly' in meta && meta.developerOnly),
    }))
    expect(actual).toEqual(expected)
    expect(findTopicMeta('gitnexus.what', 'manager')).toBeUndefined()
    expect(findTopicMeta('gitnexus.what', 'developer')?.title).toBe('What is GitNexus?')
  })

  it('uses only plain Markdown that needs no network', () => {
    for (const { topic } of topics) for (const text of textsOf(topic)) expect(text, topic.id).not.toMatch(/!\[|<\w+[^>]*>.*<\/|https?:/)
  })
})
