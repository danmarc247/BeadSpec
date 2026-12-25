import { describe, expect, it } from 'vitest'
import {
  BLOCKED_EXTENSION_IDS,
  EXTENSION_CATALOGUE,
  EXTENSION_ECOSYSTEMS,
  extensionIntegrationId,
  filterExtensions,
} from './catalogue'

describe('curated extensions catalogue', () => {
  it('covers all four ecosystems with unique IDs, valid metadata, and HTTPS homepages', () => {
    const ids = new Set<string>()
    for (const entry of EXTENSION_CATALOGUE) {
      expect(ids.has(entry.id), `duplicate id ${entry.id}`).toBe(false)
      ids.add(entry.id)
      expect(entry.name.trim().length).toBeGreaterThan(0)
      expect(entry.summary.trim().length).toBeGreaterThan(0)
      expect(entry.licence.trim().length).toBeGreaterThan(0)
      expect(entry.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(entry.accessScope.trim().length).toBeGreaterThan(0)
      expect(entry.homepage.startsWith('https://'), entry.id).toBe(true)

      if (entry.kind === 'installable') {
        expect(entry.installCommand?.trim().length, `${entry.id} installCommand`).toBeGreaterThan(0)
        expect(entry.removeCommand?.trim().length, `${entry.id} removeCommand`).toBeGreaterThan(0)
        // Supply-chain rule: no curl-to-shell or unpinned @latest installs
        expect(entry.installCommand).not.toMatch(/curl\s.*\|\s*(sh|bash)/i)
        expect(entry.installCommand).not.toMatch(/@latest\b/i)
      }
    }

    for (const ecosystem of EXTENSION_ECOSYSTEMS) {
      expect(filterExtensions(EXTENSION_CATALOGUE, ecosystem).length, ecosystem).toBeGreaterThan(0)
    }
  })

  it('never includes blocked tools (CASS, beads_viewer, beads_rust, bead-forge) anywhere in the catalogue', () => {
    const forbidden = /(?:\bcass\b|beads_viewer|beads_rust|bead-forge)/i
    for (const blocked of BLOCKED_EXTENSION_IDS) {
      expect(EXTENSION_CATALOGUE.some(entry => entry.id.toLowerCase() === blocked)).toBe(false)
    }
    for (const entry of EXTENSION_CATALOGUE) {
      const text = [
        entry.id,
        entry.name,
        entry.summary,
        entry.homepage,
        entry.installCommand ?? '',
        entry.removeCommand ?? '',
      ].join(' ')
      expect(text, entry.id).not.toMatch(forbidden)
    }
  })

  it('clearly notes PolyForm Noncommercial 1.0.0 for GitNexus MCP', () => {
    const gitnexusMcp = EXTENSION_CATALOGUE.find(entry => entry.id === 'gitnexus-agent-mcp')
    expect(gitnexusMcp).toBeDefined()
    expect(gitnexusMcp?.licence).toMatch(/PolyForm-Noncommercial-1\.0\.0/i)
    expect(gitnexusMcp?.licenceNotice).toMatch(/non-commercial/i)
    expect(gitnexusMcp?.accessScope).toContain('GITNEXUS_MCP_READ_ONLY=1')
  })

  it('filters by ecosystem and search query and maps ecosystems to integration IDs', () => {
    const beads = filterExtensions(EXTENSION_CATALOGUE, 'beads')
    expect(beads.every(entry => entry.ecosystem === 'beads')).toBe(true)
    expect(beads.some(entry => entry.id === 'stringer')).toBe(true)

    const guard = filterExtensions(EXTENSION_CATALOGUE, 'all', 'vitest')
    expect(guard.map(entry => entry.id)).toContain('openspec-guard')

    expect(extensionIntegrationId('beads')).toBeNull()
    expect(extensionIntegrationId('openspec')).toBe('openspec')
    expect(extensionIntegrationId('gascity')).toBe('gascity')
    expect(extensionIntegrationId('gitnexus')).toBe('gitnexus')
  })
})
