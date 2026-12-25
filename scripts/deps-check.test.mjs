import { describe, expect, it } from 'vitest'
import {
  formatSummaryTable,
  main,
  parseBunAudit,
  parseBunOutdated,
  parseCargoAuditJson,
  parseCargoOutdatedJson,
} from './deps-check.mjs'

describe('deps-check parsers and summary table', () => {
  it('parses bun outdated tables with ANSI escapes', () => {
    const sample = [
      'bun outdated v1.5.0',
      '|--------------------------------|---------|--------|--------|',
      '| Package                        | Current | Update | Latest |',
      '|--------------------------------|---------|--------|--------|',
      '| \x1b[33mreact\x1b[0m                          | 19.3.1  | 19.3.2 | 19.4.0 |',
      '| zustand (dependencies)         | 5.1.0   | 5.1.2  | 5.1.2  |',
      '|--------------------------------|---------|--------|--------|',
    ].join('\n')
    expect(parseBunOutdated(sample)).toEqual([
      { name: 'react', current: '19.3.1', update: '19.3.2', latest: '19.4.0' },
      { name: 'zustand (dependencies)', current: '5.1.0', update: '5.1.2', latest: '5.1.2' },
    ])
  })

  it('parses bun audit clean and vulnerable outputs', () => {
    expect(parseBunAudit('No vulnerabilities found', '', 0)).toEqual({
      advisories: 0,
      summary: 'No vulnerabilities found',
      details: [],
    })
    const dirty = parseBunAudit('2 vulnerabilities (1 high, 1 moderate)', '', 1)
    expect(dirty.advisories).toBe(2)
    expect(dirty.summary).toContain('2')
  })

  it('parses cargo audit and cargo outdated JSON outputs', () => {
    const audit = parseCargoAuditJson(JSON.stringify({
      vulnerabilities: {
        list: [{
          advisory: { id: 'RUSTSEC-2026-0001', title: 'Example issue' },
          package: { name: 'demo', version: '0.1.0' },
        }],
      },
      warnings: {
        unmaintained: [{
          kind: 'unmaintained',
          package: { name: 'oldcrate', version: '1.0.0' },
          advisory: { title: 'Unmaintained crate' },
        }],
      },
    }))
    expect(audit.vulnerabilities).toEqual([
      { id: 'RUSTSEC-2026-0001', crate: 'demo', version: '0.1.0', title: 'Example issue' },
    ])
    expect(audit.warnings).toHaveLength(1)

    const outdated = parseCargoOutdatedJson(JSON.stringify({
      dependencies: [{ name: 'reqwest', project: '0.13.3', compat: '0.13.4', latest: '0.13.4', kind: 'Normal' }],
    }))
    expect(outdated).toEqual([
      { name: 'reqwest', current: '0.13.3', compat: '0.13.4', latest: '0.13.4', kind: 'Normal' },
    ])
  })

  it('formats a readable aligned summary table and exits 0 in offline mode', () => {
    const table = formatSummaryTable([
      { ecosystem: 'npm (root)', check: 'outdated', status: 'OK', details: 'All packages up to date' },
      { ecosystem: 'Cargo', check: 'advisories', status: 'OK', details: 'No vulnerabilities or warnings' },
    ])
    expect(table).toContain('| Ecosystem  | Check      | Status | Details')
    expect(table).toContain('| npm (root) | outdated   | OK     | All packages up to date')
    expect(main(['--offline', '--json'])).toBe(0)
  })
})
