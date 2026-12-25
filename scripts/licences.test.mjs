import { describe, expect, it } from 'vitest'
import {
  cleanAuthor,
  evaluateLicenceExpression,
  normalizeUrl,
  parseCargoLock,
  parseCargoTomlDirectDeps,
  validateManifest,
} from './licences.mjs'

describe('scripts/licences.mjs helpers', () => {
  it('normalizes repository and package URLs to HTTPS', () => {
    expect(normalizeUrl('git+https://github.com/facebook/react.git')).toBe('https://github.com/facebook/react')
    expect(normalizeUrl({ url: 'git://github.com/user/repo.git' })).toBe('https://github.com/user/repo')
    expect(normalizeUrl('Wombosvideo/tw-animate-css')).toBe('https://github.com/Wombosvideo/tw-animate-css')
    expect(normalizeUrl('ssh://git@github.com/org/pkg.git')).toBe('https://github.com/org/pkg')
    expect(normalizeUrl('https://crates.io/crates/serde/')).toBe('https://crates.io/crates/serde')
    expect(normalizeUrl('')).toBeNull()
  })

  it('strips email addresses and parenthesized URLs from author fields', () => {
    expect(cleanAuthor('Jane Doe <jane@example.com> (https://example.com)')).toBe('Jane Doe')
    expect(cleanAuthor(['Alice <a@b.c>', 'Bob bob@example.org'])).toBe('Alice, Bob')
    expect(cleanAuthor({ name: 'Team <team@example.com>' })).toBe('Team')
  })

  it('parses Cargo.lock packages and Cargo.toml normal direct dependencies', () => {
    const lock = `
version = 4

[[package]]
name = "beadspec"
version = "0.5.0"

[[package]]
name = "serde"
version = "1.0.219"
source = "registry+https://github.com/rust-lang/crates.io-index"
`
    const parsed = parseCargoLock(lock)
    expect(parsed.has('beadspec@0.5.0')).toBe(false)
    expect(parsed.get('serde@1.0.219')?.name).toBe('serde')

    const toml = `
[dependencies]
serde = "1"
tauri = { version = "2" }

[target.'cfg(unix)'.dependencies]
libc = "0.2"

[dev-dependencies]
minisign = "0.11"
`
    const deps = parseCargoTomlDirectDeps(toml)
    expect([...deps].sort()).toEqual(['libc', 'serde', 'tauri'])
  })

  it('flags unreviewed or incompatible licences clearly', () => {
    expect(evaluateLicenceExpression('MIT OR Apache-2.0', 'tokio').ok).toBe(true)
    expect(evaluateLicenceExpression('GPL-3.0-only', 'bad').ok).toBe(false)
    expect(evaluateLicenceExpression('MPL-2.0', 'new-crate').ok).toBe(false)

    const violations = validateManifest({
      frontend: [{ name: 'bad-pkg', version: '1.0.0', license: 'PolyForm-Noncommercial-1.0.0', url: 'https://example.com' }],
      rust: [{ name: 'cssparser', version: '0.38.0', license: 'MPL-2.0', url: '' }],
    })
    expect(violations).toHaveLength(2)
    expect(violations[0].name).toBe('bad-pkg')
    expect(violations[1].reason).toContain('HTTPS source URL')
  })
})
