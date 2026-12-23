import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { VERSION_FILES, assertNextVersion, compareVersions, findProblems, readVersion, replaceVersion } from './version.mjs'

const root = join(import.meta.dirname, '..')
const read = path => readFileSync(join(root, path), 'utf8')

describe('app version', () => {
  it('is the same in every file and has a changelog entry', () => {
    const versions = Object.fromEntries(VERSION_FILES.map(file => [file.path, readVersion(read(file.path), file)]))
    expect(findProblems(versions, read('CHANGELOG.md'))).toEqual([])
  })

  it.each(VERSION_FILES)('changes only the app version in $path', file => {
    const before = read(file.path)
    const after = replaceVersion(before, file, '0.99.7')
    expect(readVersion(after, file)).toBe('0.99.7')
    const oldLines = before.split('\n')
    const changed = after.split('\n').filter((line, i) => line !== oldLines[i])
    expect(changed).toHaveLength(1)
  })

  it('reports files that disagree and a missing changelog entry', () => {
    expect(findProblems({ a: '0.3.0', b: '0.2.0' }, '## [0.2.0]')).toEqual([
      'b has 0.2.0, but a has 0.3.0',
      'CHANGELOG.md has no entry for 0.3.0',
    ])
  })

  it('compares numbers, not text', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1)
    expect(compareVersions('0.2.0', '0.2.0')).toBe(0)
  })

  it.each(['1.0.0', '0.2.0', '0.1.9', 'v0.3.0', undefined])('refuses %s after 0.2.0', next => {
    expect(() => assertNextVersion('0.2.0', next)).toThrow()
  })

  it('accepts a newer version below 1.0', () => {
    expect(() => assertNextVersion('0.2.0', '0.2.1')).not.toThrow()
  })
})
