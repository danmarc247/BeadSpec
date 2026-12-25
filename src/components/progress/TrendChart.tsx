import { memo, useMemo, useState } from 'react'
import type { ProgressOverview } from '../../bindings'
import { Button } from '../ui/Button'
import type { ForecastResult } from '../../lib/progress/forecast'
import {
  buildCombinedTrend,
  type OverviewSummary,
} from '../../lib/progress/measures'
import { DAY_MS, formatMinutes } from '../../lib/format/duration'
import { axisTicks, FORECAST_DAYS, formatMoment, formatPoint, PERIODS, type ProgressWindow } from '../../lib/progress/time'
import { formatPace, plural } from '../../lib/progress/words'

interface TrendChartProps {
  overview: ProgressOverview
  selectedIndices: readonly number[]
  summary: OverviewSummary
  forecast: ForecastResult
  window: ProgressWindow
}

const W = 640
const H = 210
const PAD_L = 40
const PAD_R = 64
const PAD_T = 14
const PAD_B = 26
/** Room for "Now" at the right end of the time axis. */
const NOW_WIDTH = 60

export const TrendChart = memo(function TrendChart({
  overview,
  selectedIndices,
  summary,
  forecast,
  window: time,
}: TrendChartProps) {
  const [showTable, setShowTable] = useState(false)

  const points = useMemo(
    () => buildCombinedTrend(overview, selectedIndices, time),
    [overview, selectedIndices, time],
  )

  if (points.length === 0) return null

  const { period, now } = time
  const { label, span: periodSpan, both, ms } = PERIODS[period]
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

  const xAt = (at: number) => xOf((1 - (now - at) / (2 * ms)) * span)
  const shadedX = xAt(now - ms)
  const shadedW = Math.max(0, xOf(span) - shadedX)

  const { perActiveHour, medianMinutes } = summary.pace
  const pace = [
    perActiveHour !== null && formatPace(perActiveHour),
    medianMinutes !== null && `median ${formatMinutes(medianMinutes)} from start to close`,
  ].filter((part): part is string => part !== false)

  const yTicks: number[] = []
  for (let v = 0; v <= top; v += step) yTicks.push(v)

  const xTicks = axisTicks(time).filter(({ at }) => xAt(at) < xOf(span) - NOW_WIDTH)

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
          <span className="text-xs text-(--color-fg-subtle)">Shaded: last {periodSpan}</span>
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
            aria-label={`Items done and items in total over the last ${both}. Rebuilt from the current records.`}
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
            {xTicks.map((tick) => (
              <text
                key={tick.at}
                x={xAt(tick.at)}
                y={H - 6}
                textAnchor={xAt(tick.at) < PAD_L + 24 ? 'start' : 'middle'}
                fontSize="11"
                fill="var(--color-fg-subtle)"
              >
                {tick.label}
              </text>
            ))}
            <text x={xOf(span)} y={H - 6} textAnchor="end" fontSize="11" fill="var(--color-fg-subtle)">
              Now
            </text>
          </svg>

          <p className="mt-1 text-xs text-(--color-fg-subtle)">
            Rebuilt from the current records.
            {ms > DAY_MS && summary.importedOn !== null && (
              <> Most items were recorded on {formatMoment(summary.importedOn, false)}. Earlier history may be missing.</>
            )}
          </p>

          {showTable && (
            // A scrolling area has to be reachable with the keyboard.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            <div tabIndex={0} role="region" aria-label="Values of the chart" className="mt-3 max-h-56 overflow-y-auto rounded-md border border-(--color-border) bg-(--color-surface)">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-(--color-border) text-(--color-fg-subtle)">
                    <th className="px-3 py-1.5 font-medium">Time</th>
                    <th className="px-3 py-1.5 font-medium">Done</th>
                    <th className="px-3 py-1.5 font-medium">In total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-(--color-border) tabular-nums">
                  {points.map((row) => (
                    <tr key={row.at}>
                      <td className="px-3 py-1.5 text-(--color-fg)">{formatPoint(row.at, period)}</td>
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
              {summary.finishedInPeriod.toLocaleString('en-GB')} finished in {label}
            </p>
            <p className="mt-0.5">
              {summary.finishedPrevPeriod.toLocaleString('en-GB')} in the {periodSpan} before.
            </p>
            {pace.length > 0 && <p className="mt-0.5 first-letter:uppercase">{pace.join(', ')}.</p>}
          </div>

          <div data-tour="progress-forecast">
            {forecast.kind === 'range' ? (
              <>
                <p className="text-base font-semibold text-(--color-fg)">
                  {forecast.message}
                </p>
                <p className="mt-0.5 leading-relaxed">
                  It takes the fastest and the slowest stretches of the {forecast.hours.length} active
                  hours of the last {FORECAST_DAYS} days, minus what was added to work under way. New
                  plans would come on top. It assumes that stuck items get moving.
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
            {summary.addedTotalInPeriod === 0 ? `No items added in ${label}.` : (
              <>
                {plural(summary.addedTotalInPeriod, 'item')} added in {label}:{' '}
                {summary.addedNewInPeriod} in new plans, {summary.addedLaterInPeriod} in plans already
                under way. When the upper line rises, the work grew.
              </>
            )}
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
})
