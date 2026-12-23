import { useMemo, useState } from 'react'
import type { ProgressOverview } from '../../bindings'
import { Button } from '../ui/Button'
import type { ForecastResult } from '../../lib/progress/forecast'
import {
  buildCombinedDailySeries,
  type OverviewSummary,
  type ProgressPeriod,
} from '../../lib/progress/measures'
import { plural } from '../../lib/progress/words'

interface TrendChartProps {
  overview: ProgressOverview
  selectedIndices: readonly number[]
  summary: OverviewSummary
  forecast: ForecastResult
  dayStarts: readonly number[]
  period: ProgressPeriod
}

const W = 640
const H = 210
const PAD_L = 40
const PAD_R = 64
const PAD_T = 14
const PAD_B = 26
const WINDOW_DAYS = 84

function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

export function TrendChart({
  overview,
  selectedIndices,
  summary,
  forecast,
  dayStarts,
  period,
}: TrendChartProps) {
  const [showTable, setShowTable] = useState(false)

  const points = useMemo(
    () => buildCombinedDailySeries(overview, selectedIndices, dayStarts, WINDOW_DAYS),
    [overview, selectedIndices, dayStarts],
  )

  if (points.length === 0) return null

  const last = points[points.length - 1]
  const rawStep = Math.max(1, last.total) / 4
  const mag = 10 ** Math.floor(Math.log10(rawStep))
  const step = Math.max(1, ([1, 2, 5, 10].find((k) => k * mag >= rawStep) ?? 10) * mag)
  const top = Math.max(step, Math.ceil(Math.max(1, last.total) / step) * step)

  const span = Math.max(1, points.length - 1)
  const xOf = (idx: number) => PAD_L + (idx / span) * (W - PAD_L - PAD_R)
  const yOf = (val: number) => PAD_T + (1 - val / top) * (H - PAD_T - PAD_B)

  const stepLine = (key: 'done' | 'total') =>
    points
      .map((p, idx) =>
        idx === 0
          ? `M${xOf(idx).toFixed(1)},${yOf(p[key]).toFixed(1)}`
          : `H${xOf(idx).toFixed(1)}V${yOf(p[key]).toFixed(1)}`,
      )
      .join('')

  const donePath = stepLine('done')
  const totalPath = stepLine('total')

  const shadedStartIdx = Math.max(0, points.length - 1 - Math.min(period, span))
  const shadedX = xOf(shadedStartIdx)
  const shadedW = Math.max(0, xOf(span) - shadedX)

  const yTicks: number[] = []
  for (let v = 0; v <= top; v += step) yTicks.push(v)

  const xTickIndices = [0, Math.floor(span / 3), Math.floor((span * 2) / 3), span]

  // Weekly rows for the accessible table view.
  const weeklyRows = points.filter((_, idx) => idx === 0 || idx === span || idx % 7 === 0)

  return (
    <section
      className="mt-8 progress-print-avoid-break"
      data-tour="progress-trend"
      aria-labelledby="progress-trend-heading"
    >
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="progress-trend-heading" className="text-sm font-semibold text-(--color-fg)">
          Are we moving?
        </h2>
        <div className="flex items-center gap-3">
          <span className="text-xs text-(--color-fg-subtle)">Shaded: last {period} days</span>
          <Button
            variant="link"
            size="xs"
            onClick={() => setShowTable((v) => !v)}
            className="text-xs progress-print-hide"
          >
            {showTable ? 'Hide table' : 'Show as table'}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 border-t border-(--color-border) pt-4 @wide:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] @wide:gap-10">
        <div className="min-w-0">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full"
            role="img"
            aria-label="Items done and items in total over the last 12 weeks. Rebuilt from today's records."
          >
            {/* Shaded period window */}
            <rect
              x={shadedX}
              y={PAD_T}
              width={shadedW}
              height={H - PAD_T - PAD_B}
              fill="var(--color-surface-hi)"
              fillOpacity={0.65}
            />

            {/* Gridlines & Y labels */}
            {yTicks.map((v) => (
              <g key={v}>
                <line
                  x1={PAD_L}
                  x2={W - PAD_R}
                  y1={yOf(v)}
                  y2={yOf(v)}
                  stroke="var(--color-border)"
                />
                <text
                  x={PAD_L - 8}
                  y={yOf(v) + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="var(--color-fg-subtle)"
                >
                  {v.toLocaleString('en-GB')}
                </text>
              </g>
            ))}

            {/* Done fill + lines */}
            <path
              d={`${donePath}V${yOf(0).toFixed(1)}H${PAD_L}Z`}
              fill="var(--color-chart-done)"
              fillOpacity={0.14}
            />
            <path
              d={totalPath}
              fill="none"
              stroke="var(--color-fg-muted)"
              strokeWidth={2}
            />
            <path
              d={donePath}
              fill="none"
              stroke="var(--color-chart-done)"
              strokeWidth={2}
              strokeLinejoin="round"
            />

            {/* End markers (no end numbers per DESIGN.md section 3.6) */}
            {summary.allDone ? (
              <g>
                <circle
                  cx={xOf(span)}
                  cy={yOf(last.done)}
                  r={4.5}
                  fill="var(--color-chart-done)"
                  stroke="var(--color-bg)"
                  strokeWidth={2}
                />
                <text
                  x={xOf(span) + 9}
                  y={yOf(last.done) + 4}
                  fontSize="11"
                  fontWeight={600}
                  fill="var(--color-fg)"
                >
                  All done
                </text>
              </g>
            ) : (
              <>
                <circle
                  cx={xOf(span)}
                  cy={yOf(last.total)}
                  r={4.5}
                  fill="var(--color-fg-muted)"
                  stroke="var(--color-bg)"
                  strokeWidth={2}
                />
                <text
                  x={xOf(span) + 9}
                  y={yOf(last.total) + 4}
                  fontSize="11"
                  fontWeight={600}
                  fill="var(--color-fg)"
                >
                  In total
                </text>

                <circle
                  cx={xOf(span)}
                  cy={yOf(last.done)}
                  r={4.5}
                  fill="var(--color-chart-done)"
                  stroke="var(--color-bg)"
                  strokeWidth={2}
                />
                <text
                  x={xOf(span) + 9}
                  y={yOf(last.done) + 4}
                  fontSize="11"
                  fontWeight={600}
                  fill="var(--color-fg)"
                >
                  Done
                </text>
              </>
            )}

            {/* X axis labels */}
            {xTickIndices.map((idx, i) => (
              <text
                key={idx}
                x={xOf(idx)}
                y={H - 6}
                textAnchor={i === xTickIndices.length - 1 ? 'end' : 'start'}
                fontSize="11"
                fill="var(--color-fg-subtle)"
              >
                {i === xTickIndices.length - 1 ? 'Today' : shortDate(points[idx].dayMs)}
              </text>
            ))}
          </svg>

          <p className="mt-1 text-xs text-(--color-fg-subtle)">
            Rebuilt from today&apos;s records.
            {summary.singleImportDayMs !== null && (
              <> Most items were recorded on {shortDate(summary.singleImportDayMs)}. Earlier history may be missing.</>
            )}
          </p>

          {showTable && (
            <div className="mt-3 max-h-56 overflow-y-auto rounded-md border border-(--color-border) bg-(--color-surface)">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-(--color-border) text-(--color-fg-subtle)">
                    <th className="px-3 py-1.5 font-medium">Date</th>
                    <th className="px-3 py-1.5 font-medium">Done</th>
                    <th className="px-3 py-1.5 font-medium">In total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--color-border) tabular-nums">
                  {weeklyRows.map((row) => (
                    <tr key={row.dayMs}>
                      <td className="px-3 py-1.5 text-(--color-fg)">{shortDate(row.dayMs)}</td>
                      <td className="px-3 py-1.5 text-(--color-fg-muted)">{row.done}</td>
                      <td className="px-3 py-1.5 text-(--color-fg-muted)">{row.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Pace & Forecast */}
        <div className="flex flex-col gap-4 text-xs text-(--color-fg-muted)">
          <div>
            <p className="text-base font-semibold text-(--color-fg) tabular-nums">
              {summary.finishedInPeriod.toLocaleString('en-GB')} finished in {period} days
            </p>
            <p className="mt-0.5">
              {summary.finishedPrevPeriod.toLocaleString('en-GB')} in the {period} days before.
            </p>
          </div>

          <div data-tour="progress-forecast">
            {forecast.kind === 'range' ? (
              <>
                <p className="text-base font-semibold text-(--color-fg)">
                  The rest could take {forecast.loWeeks} to {forecast.hiWeeks} weeks
                </p>
                <p className="mt-0.5 leading-relaxed">
                  That is {forecast.fromLabel} to {forecast.toLabel}. It takes the fastest and the
                  slowest 4 weeks of the last {forecast.fullWeeks}, minus what was added to work
                  under way. New plans would come on top. It assumes that stuck items get moving.
                </p>
              </>
            ) : (
              <>
                <p className="text-base font-semibold text-(--color-fg)">
                  {forecast.reason === 'done' ? 'Nothing left to estimate' : 'No estimate'}
                </p>
                <p className="mt-0.5 leading-relaxed">{forecast.message}</p>
              </>
            )}
          </div>

          <p className="leading-relaxed">
            {plural(summary.addedTotalInPeriod, 'item')} added in {period} days:{' '}
            {summary.addedNewInPeriod} in new plans, {summary.addedLaterInPeriod} in plans already
            under way. When the upper line rises, the work grew.
          </p>

          {summary.undatedChecklistSteps > 0 && (
            <p className="leading-relaxed text-(--color-fg-subtle)">
              {plural(summary.undatedChecklistSteps, 'checklist step')} have no dates and are not in
              this chart.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
