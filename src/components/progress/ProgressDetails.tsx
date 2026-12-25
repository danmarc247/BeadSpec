import { memo } from 'react'
import type { ProgressOverview } from '../../bindings'
import type { ForecastResult } from '../../lib/progress/forecast'
import type { OverviewSummary } from '../../lib/progress/measures'
import { FORECAST_DAYS, formatPoint } from '../../lib/progress/time'

interface ProgressDetailsProps {
  overview: ProgressOverview
  summary: OverviewSummary
  forecast: ForecastResult
}

export const ProgressDetails = memo(function ProgressDetails({ overview, summary, forecast }: ProgressDetailsProps) {
  return (
    <details className="mt-8 border-t border-(--color-border) pt-3 text-xs text-(--color-fg-muted) progress-print-hide">
      <summary className="cursor-pointer select-none font-medium text-(--color-fg)">
        Technical details
      </summary>

      <div className="mt-4 grid gap-5 @regular:grid-cols-2">
        {/* Source metadata */}
        <div>
          <h3 className="font-semibold text-(--color-fg)">Read summary</h3>
          <dl className="mt-1.5 space-y-1">
            <div className="flex justify-between gap-2">
              <dt>Transport</dt>
              <dd className="font-mono text-(--color-fg)">{overview.transport}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Snapshot revision</dt>
              <dd className="font-mono text-(--color-fg)">{overview.revision}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Aggregation time</dt>
              <dd className="font-mono text-(--color-fg)">{overview.elapsed_ms} ms</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>System records left out</dt>
              <dd className="font-mono text-(--color-fg)">{overview.notes.system_count}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Items in multiple plans</dt>
              <dd className="font-mono text-(--color-fg)">{overview.notes.shared_count}</dd>
            </div>
          </dl>

          <h4 className="mt-4 font-semibold text-(--color-fg)">CLI comparison</h4>
          <p className="mt-1 text-(--color-fg-subtle)">
            Run <code className="font-mono text-(--color-fg)">bd list --json --all --limit 0</code> and{' '}
            <code className="font-mono text-(--color-fg)">openspec list --json</code>. Progress leaves out
            system records, group containers, and dropped items, and uses the lower of checklist and item totals.
          </p>
        </div>

        {/* Per-plan counts */}
        <div>
          <h3 className="font-semibold text-(--color-fg)">Plans and identifiers</h3>
          <div className="mt-1.5 max-h-52 overflow-y-auto rounded-md border border-(--color-border) bg-(--color-surface) p-2">
            <table className="w-full text-left font-mono text-2xs">
              <thead>
                <tr className="border-b border-(--color-border) text-(--color-fg-subtle)">
                  <th className="pb-1 pr-2 font-medium">Key / ID</th>
                  <th className="pb-1 pr-2 font-medium">Items</th>
                  <th className="pb-1 pr-2 font-medium">Checklist</th>
                  <th className="pb-1 font-medium">Used</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-(--color-border)">
                {summary.pieces.slice(0, 50).map((fig) => (
                  <tr key={fig.piece.key}>
                    <td className="py-1 pr-2 text-(--color-fg)">
                      {fig.piece.slug ?? fig.piece.epic_id ?? fig.piece.key}
                    </td>
                    <td className="py-1 pr-2">
                      {fig.tracked ? `${fig.tracked.done}/${fig.tracked.total}` : '—'}
                    </td>
                    <td className="py-1 pr-2">
                      {fig.piece.checklist_error
                        ? 'error'
                        : fig.checklist
                          ? `${fig.checklist.done}/${fig.checklist.total}`
                          : '—'}
                    </td>
                    <td className="py-1">{fig.basis ?? 'none'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Dropped items */}
        {overview.notes.dropped_total > 0 && (
          <div>
            <h3 className="font-semibold text-(--color-fg)">
              Dropped items ({overview.notes.dropped_total})
            </h3>
            <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto rounded-md border border-(--color-border) bg-(--color-surface) p-2 font-mono text-2xs">
              {overview.notes.dropped.map((d) => (
                <li key={d.id} className="flex justify-between gap-2">
                  <span className="truncate text-(--color-fg)">
                    {d.id}: {d.title}
                  </span>
                  <span className="shrink-0 text-(--color-fg-subtle)">{d.rule}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Unknown labels & custom statuses */}
        {(overview.notes.unknown_labels.length > 0 || overview.notes.custom_statuses.length > 0) && (
          <div>
            <h3 className="font-semibold text-(--color-fg)">Labels and statuses</h3>
            {overview.notes.unknown_labels.length > 0 && (
              <p className="mt-1">
                Labels matching no plan:{' '}
                <span className="font-mono text-(--color-fg)">
                  {overview.notes.unknown_labels.join(', ')}
                </span>
              </p>
            )}
            {overview.notes.custom_statuses.length > 0 && (
              <p className="mt-1">
                Custom statuses:{' '}
                <span className="font-mono text-(--color-fg)">
                  {overview.notes.custom_statuses.join(', ')}
                </span>
              </p>
            )}
          </div>
        )}

        {/* The numbers behind the forecast */}
        {forecast.hours.length > 0 && (
          <div className="@regular:col-span-2">
            <h3 className="font-semibold text-(--color-fg)">
              Active hours of the last {FORECAST_DAYS} days ({forecast.hours.length})
            </h3>
            <div className="mt-1.5 flex max-h-40 flex-wrap gap-2 overflow-y-auto font-mono text-2xs">
              {forecast.hours.map((hour) => (
                <span
                  key={hour.at}
                  className="rounded-sm border border-(--color-border) bg-(--color-surface) px-2 py-1"
                >
                  {formatPoint(hour.at, '24h')}: +{hour.finished} done / -{hour.addedLater} added (net {hour.net})
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </details>
  )
})
