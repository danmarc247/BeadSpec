import { describe, expect, it } from 'vitest'
import { wordingFor, type HelpAudience } from '../help/types'
import { CODE_WORDS } from '../toolFacts/managerWords'
import { ENVIRONMENTS_ABOUT, environmentAbout, type EnvironmentAbout } from './about'
import { ENVIRONMENTS } from './facts'
import { ENVIRONMENT_IDS } from './types'

const AUDIENCES: readonly HelpAudience[] = ['manager', 'developer']
const textsOf = ({ summary, stores, details }: EnvironmentAbout, audience: HelpAudience) =>
  [summary, stores, ...Object.values(details)].map(text => wordingFor(text, audience))
const sentences = (text: string) => text.split(/(?<=[.!?”])\s+(?=[A-Z“`*])/).length

describe('the text about each environment', () => {
  it('starts with Herdr and OpenChamber, in the order of the guides', () => {
    expect(ENVIRONMENT_IDS.slice(0, 2)).toEqual(['herdr', 'openchamber'])
    expect(ENVIRONMENTS_ABOUT.map(({ id }) => id)).toEqual([...ENVIRONMENT_IDS])
    expect(ENVIRONMENTS.map(({ id, name }) => [id, name])).toEqual(ENVIRONMENTS_ABOUT.map(({ id, name }) => [id, name]))
    expect(environmentAbout('rex').name).toBe('Rex')
  })

  it.each(AUDIENCES)('is complete and brief for a %s', audience => {
    for (const about of ENVIRONMENTS_ABOUT) {
      expect(wordingFor(about.summary, audience).length, about.id).toBeLessThan(125)
      for (const text of textsOf(about, audience)) {
        expect(text, about.id).toMatch(/\.$/)
        expect(sentences(text), `${about.id}: ${text}`).toBeLessThanOrEqual(5)
      }
    }
  })

  it('keeps code words, folders and commands away from managers', () => {
    const texts = ENVIRONMENTS_ABOUT.flatMap(about => textsOf(about, 'manager'))
    expect(texts.filter(text => CODE_WORDS.test(text.replace(/terminal sessions/g, '')) || /[`~]/.test(text))).toEqual([])
  })

  it('names a source for what is stored, and claims no live test', () => {
    for (const about of ENVIRONMENTS_ABOUT) {
      expect(about.storesSources.length, about.id).toBeGreaterThan(0)
      for (const { url } of about.storesSources) expect(new URL(url).protocol).toBe('https:')
      expect(about.needed).toBe(false)
    }
    expect(JSON.stringify(ENVIRONMENTS_ABOUT)).not.toMatch(/we (have )?(tested|tried)|was tested|tested by us/i)
  })
})
