import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { releaseNotes } from './release-notes.mjs'

const repository = 'danmarc247/BeadSpecPlus'
const changelog = `# Changelog

## [Unreleased]

## [0.3.0] - 2027-01-10

See the [README](README.md#whats-new) and [Beads](https://example.com/beads).

### Added
- Something new

## [0.2.0] - 2026-12-21

### Added
- Something old

[Unreleased]: https://example.com/commits
[0.3.0]: https://example.com/0.3.0
`
const notes = options => releaseNotes({ changelog, repository, version: '0.3.0', tag: 'v0.3.0', ...options })

describe('release notes', () => {
  it('contain only the section of the tagged version', () => {
    const text = notes()
    expect(text).toContain('- Something new')
    expect(text).not.toContain('Something old')
    expect(text).not.toContain('## [0.3.0]')
  })

  it('leave out the link list at the end of the changelog', () => {
    const text = notes({ version: '0.2.0', tag: 'v0.2.0' })
    expect(text).toContain('- Something old')
    expect(text).not.toContain('example.com')
  })

  it('point relative links at the tagged files, because releases have no folder', () => {
    const text = notes()
    expect(text).toContain('(https://github.com/danmarc247/BeadSpecPlus/blob/v0.3.0/README.md#whats-new)')
    expect(text).toContain('(https://example.com/beads)')
    expect(text).toContain('/blob/v0.3.0/docs-site/guide/installation.md')
  })

  it.each(['v0.2.0', '0.3.0', 'main', undefined])('refuse the tag %s for version 0.3.0', tag => {
    expect(() => notes({ tag })).toThrow('v0.3.0')
  })

  it('refuse a version without changes', () => {
    expect(() => notes({ version: '0.4.0', tag: 'v0.4.0' })).toThrow('CHANGELOG.md')
    expect(() => notes({ changelog: '## [0.3.0] - 2027-01-10\n\n## [0.2.0]\n- Old' })).toThrow('CHANGELOG.md')
  })

  it('work for the current version with either line ending', () => {
    const root = join(import.meta.dirname, '..')
    const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    const real = readFileSync(join(root, 'CHANGELOG.md'), 'utf8').replaceAll('\r\n', '\n')
    const text = notes({ changelog: real, version, tag: `v${version}` })
    expect(text).toMatch(/^### /m)
    expect(notes({ changelog: real.replaceAll('\n', '\r\n'), version, tag: `v${version}` })).toBe(text)
  })
})
