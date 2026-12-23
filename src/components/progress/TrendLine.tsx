import { useMemo } from 'react'
import type { ProgressSeries } from '../../bindings'
import { buildPieceTrend } from '../../lib/progress/measures'
import type { ProgressWindow } from '../../lib/progress/time'

interface TrendLineProps {
  series: ProgressSeries
  window: ProgressWindow
  hasTrackedItems: boolean
  hasChecklist: boolean
  isJustPlanned: boolean
}

const WIDTH = 128
const HEIGHT = 30

export function TrendLine({
  series,
  window: period,
  hasTrackedItems,
  hasChecklist,
  isJustPlanned,
}: TrendLineProps) {
  const points = useMemo(
    () => (hasTrackedItems && !isJustPlanned ? buildPieceTrend(series, period) : []),
    [series, period, hasTrackedItems, isJustPlanned],
  )

  if (!hasTrackedItems || isJustPlanned) {
    return (
      <span className="text-xs text-(--color-fg-subtle)">
        {hasChecklist && !hasTrackedItems ? 'Checklist only' : ''}
      </span>
    )
  }

  const maxTotal = Math.max(1, ...points.map((p) => p.total))
  const span = Math.max(1, points.length - 1)
  const x = (i: number) => (i / span) * (WIDTH - 4)
  const y = (v: number) => 2 + (1 - v / maxTotal) * (HEIGHT - 4)

  const stepPath = (key: 'done' | 'total') =>
    points
      .map((p, i) =>
        i === 0
          ? `M0,${y(p[key]).toFixed(1)}`
          : `H${x(i).toFixed(1)}V${y(p[key]).toFixed(1)}`,
      )
      .join('')

  const donePath = stepPath('done')
  const totalPath = stepPath('total')

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-7 w-full overflow-visible"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d={`${donePath}V${HEIGHT}H0Z`}
        fill="var(--color-chart-done)"
        fillOpacity={0.18}
      />
      <path
        d={totalPath}
        fill="none"
        stroke="var(--color-fg-subtle)"
        strokeOpacity={0.75}
        strokeWidth={1.25}
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={donePath}
        fill="none"
        stroke="var(--color-chart-done)"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
