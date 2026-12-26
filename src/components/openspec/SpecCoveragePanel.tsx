import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { CoverageVerdict } from '../../bindings'
import { checkSpecCoverage } from '../../ipc'
import { isSshProject } from '../../lib/projectPath'
import { useCopyFeedback } from '../../lib/usability/useCopyFeedback'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

interface SpecCoveragePanelProps {
  project: string
  changeSlug?: string
}

const VERDICT_BADGE: Record<CoverageVerdict, { label: string; variant: 'success' | 'info' | 'warning' | 'danger' | 'muted' }> = {
  pass_selector: { label: 'Linked', variant: 'success' },
  pass_similarity: { label: 'Matched', variant: 'info' },
  uncertain: { label: 'Uncertain', variant: 'warning' },
  fail: { label: 'Unlinked', variant: 'danger' },
  skip: { label: 'Non-testable', variant: 'muted' },
}

/**
 * Deterministic OpenSpec scenario-to-test coverage panel (`spec-guard` convention).
 * Never runs tests and never calls an LLM.
 */
export function SpecCoveragePanel({ project, changeSlug }: SpecCoveragePanelProps) {
  const [expanded, setExpanded] = useState(false)
  const [filter, setFilter] = useState<'all' | 'issues'>('all')
  const { copiedKey, copy } = useCopyFeedback()
  const ssh = isSshProject(project)

  const query = useQuery({
    queryKey: ['spec-coverage', project, changeSlug ?? '__main__'],
    queryFn: () => checkSpecCoverage(project, changeSlug ?? null),
    enabled: !ssh && Boolean(project),
    staleTime: 60_000,
    retry: false,
  })

  if (ssh) return null
  const report = query.data
  if (!report || report.total === 0) return null

  const covered = report.pass_selector + report.pass_similarity
  const visibleRows =
    filter === 'issues'
      ? report.rows.filter(r => r.verdict === 'fail' || r.verdict === 'uncertain')
      : report.rows

  return (
    <section
      data-testid="spec-coverage-panel"
      className="flex flex-col gap-2 rounded-lg border border-(--color-border) bg-(--color-surface) p-3.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Icon name="ShieldCheck" size="sm" className="text-(--color-accent-text)" />
          <span className="font-semibold text-(--color-fg)">Spec Test Coverage</span>
          <Badge variant={report.fail === 0 ? 'success' : 'warning'}>
            {covered}/{report.total} matched
          </Badge>
          {report.pass_selector > 0 && <Badge variant="success">{report.pass_selector} selector</Badge>}
          {report.uncertain > 0 && <Badge variant="warning">{report.uncertain} uncertain</Badge>}
          {report.fail > 0 && <Badge variant="danger">{report.fail} unlinked</Badge>}
          {report.skip > 0 && <Badge variant="muted">{report.skip} non-testable</Badge>}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-2xs text-(--color-fg-subtle)">
            {report.indexed_tests} tests in {report.scanned_test_files} files
          </span>
          <Button size="xs" variant="ghost" onClick={() => setExpanded(v => !v)}>
            {expanded ? 'Hide scenarios' : 'Inspect scenarios'}
          </Button>
        </div>
      </div>

      {expanded && (
        <div className="flex flex-col gap-2 border-t border-(--color-border) pt-2">
          <div className="flex items-center gap-2">
            <Button
              size="xs"
              variant={filter === 'all' ? 'primary' : 'secondary'}
              onClick={() => setFilter('all')}
            >
              All ({report.rows.length})
            </Button>
            <Button
              size="xs"
              variant={filter === 'issues' ? 'primary' : 'secondary'}
              onClick={() => setFilter('issues')}
            >
              Needs attention ({report.fail + report.uncertain})
            </Button>
          </div>
          <div className="max-h-72 overflow-y-auto rounded border border-(--color-border)">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-(--color-border) bg-(--color-surface-hi) text-2xs text-(--color-fg-subtle)">
                  <th className="px-2 py-1 font-medium">Scenario</th>
                  <th className="px-2 py-1 font-medium">Verdict</th>
                  <th className="px-2 py-1 font-medium">Test / Detail</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map(row => {
                  const badge = VERDICT_BADGE[row.verdict]
                  const directive = row.matched_test
                    ? `<!-- openspec-guard:test="${row.matched_test}" -->`
                    : null
                  return (
                    <tr key={row.id} className="border-b border-(--color-border) last:border-b-0">
                      <td className="px-2 py-1.5">
                        <div className="font-medium text-(--color-fg)">{row.scenario}</div>
                        <div className="text-2xs text-(--color-fg-subtle)">{row.requirement}</div>
                      </td>
                      <td className="px-2 py-1.5 align-top">
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </td>
                      <td className="px-2 py-1.5 align-top">
                        {row.matched_test ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <code className="font-mono text-2xs text-(--color-fg)">
                              {row.matched_file}:{row.matched_line}
                            </code>
                            <span className="text-2xs text-(--color-fg-muted)">{row.matched_test}</span>
                            {row.verdict !== 'pass_selector' && directive && (
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => void copy(row.id, directive)}
                              >
                                {copiedKey === row.id ? 'Copied directive' : 'Copy selector'}
                              </Button>
                            )}
                          </div>
                        ) : (
                          <span className="text-2xs text-(--color-fg-subtle)">{row.detail}</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}
