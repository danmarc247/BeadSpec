import { describe, expect, it } from 'vitest'
import {
  formatSeverityBreakdown,
  parseWorkerProvenance,
  priorityToSeverity,
} from './worker-findings'

describe('parseWorkerProvenance', () => {
  it('accepts the canonical worker prefix', () => {
    const notes = 'Auto-filed by ruflo-security worker on 2026-05-17T10:00Z. Branch: main\nDetails'

    expect(parseWorkerProvenance(notes)).toEqual({
      worker: 'security',
      firstLine: 'Auto-filed by ruflo-security worker on 2026-05-17T10:00Z. Branch: main',
    })
  })

  it('accepts the legacy worker prefix without the worker marker', () => {
    const notes = 'Auto-filed by ruflo-security-audit on 2026-05-17T10:00Z. Branch: main\nDetails'

    expect(parseWorkerProvenance(notes)).toEqual({
      worker: 'security-audit',
      firstLine: 'Auto-filed by ruflo-security-audit on 2026-05-17T10:00Z. Branch: main',
    })
  })

  it('accepts legacy hyphenated worker names', () => {
    const notes = 'Auto-filed by ruflo-test-gap-detector on 2026-05-17T10:00Z'

    expect(parseWorkerProvenance(notes)).toEqual({
      worker: 'test-gap-detector',
      firstLine: notes,
    })
  })

  it('rejects mid-string occurrences', () => {
    expect(parseWorkerProvenance('Note: Auto-filed by ruflo-security-audit on 2026-05-17T10:00Z')).toBeNull()
  })

  it('rejects malformed delimiters', () => {
    expect(parseWorkerProvenance('Auto-filed by ruflo-security-audit on2026-05-17T10:00Z')).toBeNull()
  })

  it('rejects null, undefined, and empty notes', () => {
    expect(parseWorkerProvenance(null)).toBeNull()
    expect(parseWorkerProvenance(undefined)).toBeNull()
    expect(parseWorkerProvenance('')).toBeNull()
  })

  it('rejects invalid worker tokens', () => {
    expect(parseWorkerProvenance('Auto-filed by ruflo-SecurityAudit on 2026-05-17T10:00Z')).toBeNull()
  })
})

describe('worker finding formatting', () => {
  it('maps priorities to severity labels', () => {
    expect([0, 1, 2, 3, 4].map(priorityToSeverity)).toEqual(['critical', 'high', 'medium', 'low', 'backlog'])
    expect(priorityToSeverity(99)).toBe('unknown')
  })

  it('formats nonzero severity breakdowns in priority order', () => {
    expect(formatSeverityBreakdown([2, 0, 1, 2, 4, 99])).toBe('1 critical, 1 high, 2 medium, 1 backlog, 1 unknown')
    expect(formatSeverityBreakdown([])).toBe('')
  })
})
