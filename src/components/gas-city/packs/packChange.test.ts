import { describe, expect, it } from 'vitest'
import type { CataloguePack, CitySummary, GcInstall, PackRun } from '../../../bindings'
import { addChange, canChange, doneText, fileHunks, losesComments, startsNew, updateChange } from './packChange'

const release = (version: string, commit: string) => ({ version, commit, hash: null, description: null })
const PACK: CataloguePack = {
  id: 'gascity', registry: null, name: 'gascity', import_name: 'gc', description: '', source: 'https://github.com/demo/packs/tree/main/gascity', publisher: null, maintained: true, featured: false,
  releases: [release('0.1.7', 'c7'), release('0.1.6', 'c6')],
}

describe('the change to ask for', () => {
  it('lets gc choose the newest version of its own packs, and names an older one', () => {
    const add = (version: string) => addChange(PACK, { kind: 'city' }, version)
    expect(add('0.1.7')).toMatchObject({ kind: 'add', name: 'gc', version: null, commit: 'c7' })
    expect(add('0.1.6')).toMatchObject({ version: '0.1.6', commit: 'c6' })
  })

  it('names the commit of packs that gc cannot look up', () => {
    expect(addChange({ ...PACK, maintained: false }, { kind: 'rig', rig: 'web' }, '0.1.7')).toMatchObject({ version: 'sha:c7', commit: 'c7', scope: { rig: 'web' } })
  })

  it('updates the entry of the city under its own name and source', () => {
    const used = { name: 'mine', scope: { kind: 'city' as const }, source: `${PACK.source}/`, constraint: '^0.1', version: '0.1.6', commit: 'c6', local: false, built_in: false }
    expect(updateChange(used, PACK)).toEqual({ kind: 'update', name: 'mine', source: `${PACK.source}/`, scope: { kind: 'city' }, version: null, commit: 'c7' })
  })
})

it('changes only cities on this computer, with gc', () => {
  const city: CitySummary = { name: 'port-city', path: '/work/port-city', registered: true, state: 'supervisor_off', rigs: [] }
  const gc: GcInstall = { found: true, path: '/bin/gc', version: '1.5.3', note: null }
  expect(canChange(city, gc)).toBe(true)
  expect(canChange(null, gc)).toBe(false)
  expect(canChange(city, { ...gc, found: false })).toBe(false)
  expect(canChange({ ...city, path: 'ssh://demo@harbor/work/port-city' }, gc)).toBe(false)
  expect(canChange({ ...city, state: 'missing' }, gc)).toBe(false)
})

it('says what was done and where', () => {
  expect(doneText({ kind: 'remove', name: 'gc', scope: { kind: 'city' } })).toBe('gc removed')
  expect(doneText({ kind: 'remove', name: 'gc', scope: { kind: 'rig', rig: 'Web' } })).toBe('gc removed (Only Web)')
  expect(doneText({ kind: 'repair' })).toBe('Files of the packs repaired')
})

it('lists only what starts without being asked and did not before', () => {
  const run = (moment: PackRun['moment'], name: string): PackRun => ({ moment, name, kind: 'order', command: 'x', file: 'f' })
  const contents = (...runs: PackRun[]) => ({ runs }) as never
  const after = [contents(run('schedule', 'old'), run('schedule', 'new'), run('on_request', 'asked')), null, contents(run('at_once', 'brought'))]
  expect(startsNew(after, [contents(run('schedule', 'old'))]).map(({ name }) => name)).toEqual(['new', 'brought'])
  expect(startsNew(after, [])).toHaveLength(3)
})

describe('the differences of a file', () => {
  const before = '# By hand\n[pack]\nname = "town"\n\n[imports.bd]\nsource = "bd"\n'
  const after = '[pack]\n  name = "town"\n  version = ""\n\n[imports.bd]\n    source = "bd"\n  [imports.tide]\n    source = "tide"\n'

  it('leaves out lines that only moved', () => {
    const lines = fileHunks({ before, after }).flatMap(hunk => hunk.lines).filter(line => line.kind !== 'context')
    expect(lines.map(({ kind, text }) => `${kind} ${text.trim()}`)).toEqual(['removed # By hand', 'added version = ""', 'added [imports.tide]', 'added source = "tide"'])
  })

  it('numbers the lines of both files, and starts a new part after a gap', () => {
    const long = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`)
    const hunks = fileHunks({ before: long.join('\n'), after: ['new', ...long.slice(0, 19)].join('\n') })
    expect(hunks.map(({ old_start, new_start }) => [old_start, new_start])).toEqual([[1, 1], [18, 19]])
    expect(hunks[0].lines[0]).toMatchObject({ kind: 'added', old_line: null, new_line: 1 })
    expect(hunks[1].lines[hunks[1].lines.length - 1]).toMatchObject({ kind: 'removed', old_line: 20, new_line: null })
  })

  it('shows a new and a deleted file', () => {
    expect(fileHunks({ before: null, after: 'a\nb\n' })[0].lines.map(({ kind }) => kind)).toEqual(['added', 'added'])
    expect(fileHunks({ before: 'a\n', after: null })[0].lines.map(({ kind }) => kind)).toEqual(['removed'])
  })

  it('notices lost comments', () => {
    expect(losesComments({ before, after })).toBe(true)
    expect(losesComments({ before, after: `# By hand\n${after}` })).toBe(false)
  })
})
