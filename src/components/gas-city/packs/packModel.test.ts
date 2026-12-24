import { describe, expect, it } from 'vitest'
import type { CataloguePack, CityPack, PackContents, PackRun } from '../../../bindings'
import { automaticText, isAutomatic, needsNewerGc, packIcon, packRows, packKey, newestRef, partCounts, partsOf, runGroups, updateFor, versionOf } from './packModel'

const release = (version: string, digit: string) => ({ version, commit: digit.repeat(40), hash: null, description: null })
const PACK: CataloguePack = {
  id: 'tide', registry: null, name: 'tide', import_name: 'tide', description: 'Tides', source: 'https://github.com/a/packs/tree/main/tide', publisher: 'Gas City', maintained: true, featured: false,
  releases: [release('0.10.0', 'c'), release('0.9.0', 'b'), release('0.1.0', 'a')],
}
const used = (values: Partial<CityPack>): CityPack => ({
  name: 'tide', scope: { kind: 'city' }, source: PACK.source, constraint: '^0.9', version: '0.9.0', commit: 'b'.repeat(40), local: false, built_in: false, ...values,
})
const run = (moment: PackRun['moment'], name = 'x'): PackRun => ({ moment, kind: 'agent', name, command: 'x', file: 'x' })
const EMPTY: PackContents = {
  name: 'tide', requires_gc: null, hash_matches: true, hash: '', agents: [], orders: [], formulas: [], commands: [], skills: [], services: [], checks: [], imports: [], runs: [], readme: null,
}

describe('versions', () => {
  it('names a fixed commit by its version in the registry', () => {
    const fixed = used({ version: `sha:${'a'.repeat(40)}`, commit: 'a'.repeat(40), constraint: `sha:${'a'.repeat(40)}` })
    expect(versionOf(fixed, PACK)).toBe('0.1.0')
    expect(versionOf(fixed)).toBe('commit aaaaaaa')
    expect(versionOf(used({}))).toBe('0.9.0')
    expect(versionOf(used({ version: null, commit: null }), PACK)).toBeNull()
  })

  it('offers an update only from a version that the registry knows', () => {
    expect(updateFor(used({}), PACK)).toBe('0.10.0')
    expect(updateFor(used({ version: '0.10.0', commit: 'c'.repeat(40) }), PACK)).toBeNull()
    expect(updateFor(used({ version: `sha:${'f'.repeat(40)}`, commit: 'f'.repeat(40) }), PACK)).toBeNull()
    expect(updateFor(used({}), undefined)).toBeNull()
  })

  it('finds the packs of a city in the registry by their source', () => {
    const rows = packRows([PACK], new Map([[packKey(newestRef(PACK)), { source: PACK.source, commit: 'c'.repeat(40), contents: EMPTY, problem: null, detail: null }]]), [used({ source: `${PACK.source}/`, name: 'other-name' })])
    expect(rows[0].used).toHaveLength(1)
    expect(rows[0].lookup?.contents).toBe(EMPTY)
  })

  it.each([
    ['>=9.0.0', '1.5.3', '9.0.0'], ['>=1.5.3', '1.5.3', null], ['>= 1.5', 'v1.5.3', null], ['>=1.10.0', '1.9.9', '1.10.0'],
    ['^2', '1.5.3', null], [null, '1.5.3', null], ['>=9.0.0', null, null],
  ])('compares the needed version %s with %s', (required, installed, missing) => {
    expect(needsNewerGc(required, installed)).toBe(missing)
  })
})

describe('contents', () => {
  it('counts what a person can use', () => {
    const contents: PackContents = {
      ...EMPTY,
      agents: [{ name: 'keeper', description: null, scope: 'city', provider: null, always_on: true }],
      formulas: [{ name: 'base', description: null, internal: true }, { name: 'build', description: null, internal: false }, { name: 'review', description: null, internal: false }],
      orders: [{ name: 'sweep', description: 'Tidy up', trigger: 'cooldown', when: '15m', formula: null }],
    }
    expect(partCounts(contents).map(({ text }) => text)).toEqual(['1 agent', '2 formulas', '1 order'])
    expect(partsOf(contents, 'orders')[0].note).toBe('Every 15 minutes')
    expect(partsOf(contents, 'agents')[0].note).toBe('Always running')
    expect(packIcon(contents)).toBe('Workflow')
    expect(packIcon(null)).toBe('Package')
  })

  it('groups what runs by moment, the automatic ones first', () => {
    const runs = [run('on_request'), run('schedule', 'b'), run('at_once'), run('schedule', 'a')]
    expect(runGroups(runs).map(({ moment, runs: own }) => [moment, own.length])).toEqual([['at_once', 1], ['schedule', 2], ['on_request', 1]])
    expect(runs.filter(isAutomatic)).toHaveLength(3)
  })

  it.each([
    [['on_request', 'with_agent'], null], [['schedule'], 'Runs on a schedule'], [['schedule', 'at_once'], 'Runs in the background'], [['at_once', 'always_on'], 'Keeps an agent running'],
  ] as const)('says for %j whether something starts automatically', (moments, text) => {
    expect(automaticText({ ...EMPTY, runs: moments.map(moment => run(moment)) })).toBe(text)
  })
})
