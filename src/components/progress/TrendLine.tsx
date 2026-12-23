import { useMemo } from 'react'
import type { ProgressSeries } from '../../bindings'
import { buildPieceDailySeries } from '../../lib/progress/measures'

interface TrendLineProps {
  series: ProgressSeries
  dayStarts: readonly number[]
  hasTrackedItems: boolean
  hasChecklist: boolean
  isFirstDay: boolean
}

const WIDTH = 128
const HEIGHT = 30

export function TrendLine({
  series,
  dayStarts,
  hasTrackedItems,
  hasChecklist,
  isFirstDay,
}: TrendLineProps) {
  const points = useMemo(
    () => (hasTrackedItems && !isFirstDay ? buildPieceDailySeries(series, dayStarts, 84) : []),
    [series, dayStarts, hasTrackedItems, isFirstDay],
  )

  if (!hasTrackedItems || isFirstDay) {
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
