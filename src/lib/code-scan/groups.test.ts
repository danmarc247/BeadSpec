import { describe, expect, it } from 'vitest'
import type { ScannedFinding } from '../../bindings'
import { importable, ruleIds, scanRows, selectionOf, toggled } from './groups'

const finding = (key: string, rule: string, file: string | null, line: number | null, issue?: string): ScannedFinding => ({
  finding: {
    key, tool: 'Scanner', rule, rule_text: null, help_url: null, level: 'warning', priority: 2, message: key, file, line, code: null,
  },
  issue: issue ? { id: issue, title: issue, status: 'open' } : null,
})

const FINDINGS = [
  finding('a9', 'eval', 'a.ts', 9),
  finding('a2', 'eval', 'a.ts', 2),
  finding('b1', 'eval', 'b.ts', 1, 'H-1'),
  finding('x', 'types', null, null),
]
const shape = (closed: string[] = []) => scanRows(FINDINGS, new Set(closed)).map(row =>
  row.kind === 'finding' ? row.id : row.kind === 'file' ? `  ${row.file}` : `${row.rule} ${row.findings.length}`)

describe('the preview of a scan', () => {
  it('is grouped by rule and file, with the lines in order', () => {
    expect(shape()).toEqual(['eval 3', '  a.ts', 'a2', 'a9', '  b.ts', 'b1', 'types 1', '  No file', 'x'])
  })

  it('hides the findings of a closed rule', () => {
    expect(shape(['Scanner\neval'])).toEqual(['eval 3', 'types 1', '  No file', 'x'])
    expect(shape([...ruleIds(FINDINGS)])).toEqual(['eval 3', 'types 1'])
  })

  it('selects a group without the findings that have an issue', () => {
    const [a9, a2, b1] = FINDINGS
    const group = [a9, a2, b1]
    expect(importable(group)).toEqual([a9, a2])
    expect(selectionOf(group, new Set())).toBe('none')
    expect(selectionOf(group, new Set(['a2']))).toBe('some')
    expect([...toggled(group, new Set(['a2', 'x']))].sort()).toEqual(['a2', 'a9', 'x'])
    expect([...toggled(group, new Set(['a2', 'a9', 'x']))]).toEqual(['x'])
    // Nothing to select is not "all".
    expect(selectionOf([b1], new Set())).toBe('none')
  })
})
