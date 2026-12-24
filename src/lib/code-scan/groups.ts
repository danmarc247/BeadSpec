import type { ScannedFinding } from '../../bindings'

/** One line of the preview. A rule or file stands for the findings below it. */
export type ScanRow =
  | { kind: 'rule'; id: string; rule: string; text: string | null; helpUrl: string | null; findings: ScannedFinding[]; isOpen: boolean }
  | { kind: 'file'; id: string; file: string; findings: ScannedFinding[] }
  | { kind: 'finding'; id: string; finding: ScannedFinding }

function groupBy(findings: readonly ScannedFinding[], keyOf: (finding: ScannedFinding) => string) {
  const groups = new Map<string, ScannedFinding[]>()
  for (const finding of findings) {
    const key = keyOf(finding)
    const group = groups.get(key)
    if (group) group.push(finding)
    else groups.set(key, [finding])
  }
  return groups
}

/** Rules, their files and the findings in them, each in the order of the list that comes in. */
export function scanRows(findings: readonly ScannedFinding[], closedRules: ReadonlySet<string>): ScanRow[] {
  const rows: ScanRow[] = []
  // Two scanners can use the same name for different rules.
  for (const [ruleId, ofRule] of groupBy(findings, ({ finding }) => `${finding.tool}\n${finding.rule}`)) {
    const { rule, rule_text: text, help_url: helpUrl } = ofRule[0].finding
    const isOpen = !closedRules.has(ruleId)
    rows.push({ kind: 'rule', id: ruleId, rule, text, helpUrl, findings: ofRule, isOpen })
    if (!isOpen) continue
    for (const [file, ofFile] of groupBy(ofRule, ({ finding }) => finding.file ?? '')) {
      rows.push({ kind: 'file', id: `${ruleId}\n${file}`, file: file || 'No file', findings: ofFile })
      const byLine = [...ofFile].sort((a, b) => (a.finding.line ?? 0) - (b.finding.line ?? 0))
      for (const finding of byLine) rows.push({ kind: 'finding', id: finding.finding.key, finding })
    }
  }
  return rows
}

export const ruleIds = (findings: readonly ScannedFinding[]) =>
  new Set(findings.map(({ finding }) => `${finding.tool}\n${finding.rule}`))

/** Findings that can become an issue: those without one. */
export const importable = (findings: readonly ScannedFinding[]) => findings.filter(({ issue }) => issue === null)

/** Whether all, some or none of the findings that can be imported are selected. */
export function selectionOf(findings: readonly ScannedFinding[], selected: ReadonlySet<string>): 'all' | 'some' | 'none' {
  const free = importable(findings)
  const count = free.filter(({ finding }) => selected.has(finding.key)).length
  return count === 0 ? 'none' : count === free.length ? 'all' : 'some'
}

/** Selects the findings, or takes them out when all of them were selected. */
export function toggled(findings: readonly ScannedFinding[], selected: ReadonlySet<string>): Set<string> {
  const next = new Set(selected)
  const isOn = selectionOf(findings, selected) === 'all'
  for (const { finding } of importable(findings)) {
    if (isOn) next.delete(finding.key)
    else next.add(finding.key)
  }
  return next
}
