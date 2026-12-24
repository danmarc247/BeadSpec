import { describe, expect, it } from 'vitest'
import { CHECKED_ON, ENVIRONMENTS } from './facts'
import { ENVIRONMENT_IDS, TOPICS } from './types'

const products = ENVIRONMENTS.flatMap(environment =>
  environment.products.map(product => [product.name, product] as const))

describe('what BeadSpec+ says about agent environments', () => {
  it('covers all of them, with both programs that are called Herdr', () => {
    expect(ENVIRONMENTS.map(environment => environment.id)).toEqual([...ENVIRONMENT_IDS])
    expect(products.map(([, product]) => product.app)).toEqual([
      'herdr_terminal', 'herdr_desktop', 'openchamber', 't3code', 'paseo', 'rex', 'paradev', 'orca',
    ])
  })

  it.each(products)('%s answers every topic with a reason and a source', (_name, product) => {
    expect(Object.keys(product.support).sort()).toEqual(TOPICS.map(topic => topic.id).sort())
    for (const claim of Object.values(product.support)) {
      expect(claim.reason).toMatch(/^[A-Z].{15,}\.$/)
      expect(claim.sources.length).toBeGreaterThan(0)
      for (const source of claim.sources) {
        expect(new URL(source.url).protocol).toBe('https:')
        expect(source.label).not.toBe('')
      }
    }
  })

  it('says when and for which version this was checked', () => {
    expect(new Date(CHECKED_ON).toISOString().slice(0, 10)).toBe(CHECKED_ON)
    for (const [, product] of products) expect(product.version).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it('never claims a live test', () => {
    expect(JSON.stringify(ENVIRONMENTS)).not.toMatch(/we (have )?(tested|tried)|was tested|tested by us/i)
  })

  it('says for every add-on who made it, what it changes, and if it has a licence', () => {
    const addOns = products.flatMap(([, product]) => product.addOns)
    for (const addOn of addOns) {
      expect(new URL(addOn.url).protocol).toBe('https:')
      expect(addOn.lastActivity).toMatch(/^2026-\d\d(-\d\d)?$/)
      expect(addOn.license).not.toBe('')
      for (const text of [addOn.author, addOn.what, addOn.writes]) expect(text).not.toBe('')
    }
    expect(addOns.filter(addOn => addOn.license === null).map(addOn => `${addOn.author}/${addOn.name}`)).toEqual([
      'rodrigosetti/herdr-beads', 'gcaton/herdr-beads-mod', 'seniorkonung/paseo-openspec-orchestrator', 'johnstegeman/rex-config',
    ])
  })

  it('says that nobody at Orca has reviewed the plugins, and what Orca lets an agent do', () => {
    const orca = ENVIRONMENTS.find(({ id }) => id === 'orca')!
    expect(orca.products[0].addOns.length).toBeGreaterThan(0)
    expect(orca.products[0].addOnsNote).toContain('Nobody at Orca has reviewed them')
    expect(orca.goodToKnow.join(' ')).toMatch(/screen reader.*permission checks/)
  })

  it('names no tool whose licence shuts people out', () => {
    // bv and the add-ons that need it, and CASS.
    expect(JSON.stringify(ENVIRONMENTS)).not.toMatch(/beads-viewer|paseo-bm|\bCASS\b/i)
  })
})
