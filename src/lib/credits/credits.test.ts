import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import rawManifest from './generated.json'
import { evaluateLicenceExpression, validateCreditsManifest } from './policy'
import type { CreditsManifest } from './types'

const manifest = rawManifest as CreditsManifest
const root = join(import.meta.dirname, '../../..')

describe('credits manifest', () => {
  it('is present, non-empty, and includes authors, tools, frontend and Rust libraries', () => {
    expect(manifest.app.name).toBe('BeadSpec+')
    expect(manifest.app.license).toBe('MIT OR Apache-2.0')
    expect(manifest.authors.length).toBeGreaterThanOrEqual(2)
    expect(manifest.authors.some(a => a.name === 'Dean Hart' && a.copyright.includes('Dean Hart'))).toBe(true)

    expect(manifest.tools.length).toBeGreaterThanOrEqual(10)
    for (const toolName of ['Beads', 'Dolt', 'OpenSpec', 'Gas City', 'GitNexus']) {
      expect(manifest.tools.some(tool => tool.name === toolName), toolName).toBe(true)
    }

    expect(manifest.frontend.length).toBeGreaterThan(100)
    expect(manifest.frontend.some(pkg => pkg.name === 'react' && pkg.direct)).toBe(true)
    expect(manifest.frontend.some(pkg => pkg.name === '@fontsource-variable/inter' && pkg.license === 'OFL-1.1')).toBe(true)

    expect(manifest.rust.length).toBeGreaterThan(200)
    expect(manifest.rust.some(crate => crate.name === 'tauri' && crate.direct)).toBe(true)
    expect(manifest.rust.some(crate => crate.name === 'cssparser' && crate.license === 'MPL-2.0')).toBe(true)
  })

  it('conforms to the licence compatibility policy in docs/developers/licences.md', () => {
    expect(validateCreditsManifest(manifest)).toEqual([])
  })

  it('has valid HTTPS source links and contains no personal paths or email addresses', () => {
    const allEntries = [...manifest.authors, ...manifest.tools, ...manifest.frontend, ...manifest.rust]
    for (const entry of allEntries) {
      expect(entry.url, entry.name).toMatch(/^https:\/\//)
    }
    const raw = JSON.stringify(manifest)
    expect(raw).not.toContain('/home/')
    expect(raw).not.toMatch(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)
  })

  it('matches the checked-in THIRD-PARTY-NOTICES file', () => {
    const noticesPath = join(root, manifest.app.noticesPath)
    expect(existsSync(noticesPath)).toBe(true)
    const notices = readFileSync(noticesPath, 'utf8')
    expect(notices).toContain('Copyright (c) 2026 Dean Hart')
    expect(notices).toContain('Mozilla Public License')
    expect(notices).toContain('SIL OPEN FONT LICENSE')
    expect(notices).toContain('cssparser')
    expect(notices).toContain('GitNexus')
    expect(notices).not.toContain('/home/')
  })
})

describe('licence policy evaluation', () => {
  it('accepts permissive licences, disjunctive choices, and reviewed exceptions', () => {
    expect(evaluateLicenceExpression('MIT', 'react').ok).toBe(true)
    expect(evaluateLicenceExpression('MIT OR Apache-2.0', 'serde').ok).toBe(true)
    expect(evaluateLicenceExpression('MIT/Apache-2.0', 'legacy').ok).toBe(true)
    expect(evaluateLicenceExpression('MIT OR Apache-2.0 OR LGPL-2.1-or-later', 'r-efi').ok).toBe(true)
    expect(evaluateLicenceExpression('(MIT OR Apache-2.0) AND Unicode-3.0', 'icu_normalizer').ok).toBe(true)
    expect(evaluateLicenceExpression('Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT', 'rustix').ok).toBe(true)
    expect(evaluateLicenceExpression('OFL-1.1', '@fontsource-variable/inter').ok).toBe(true)
    expect(evaluateLicenceExpression('MPL-2.0', 'cssparser').ok).toBe(true)
  })

  it('rejects incompatible, unreviewed, or missing licences', () => {
    expect(evaluateLicenceExpression('GPL-3.0-only', 'bad-crate').ok).toBe(false)
    expect(evaluateLicenceExpression('AGPL-3.0-or-later', 'bad-crate').ok).toBe(false)
    expect(evaluateLicenceExpression('LGPL-2.1-only', 'bad-crate').ok).toBe(false)
    expect(evaluateLicenceExpression('PolyForm-Noncommercial-1.0.0', 'bad-pkg').ok).toBe(false)
    expect(evaluateLicenceExpression('MIT AND GPL-3.0-only', 'mixed-crate').ok).toBe(false)
    expect(evaluateLicenceExpression('MPL-2.0', 'unreviewed-mpl-crate').ok).toBe(false)
    expect(evaluateLicenceExpression('OFL-1.1', 'unreviewed-font').ok).toBe(false)
    expect(evaluateLicenceExpression('', 'missing-lic').ok).toBe(false)
  })
})
