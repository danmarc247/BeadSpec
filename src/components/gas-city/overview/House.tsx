import type { ShownAgentState } from '../shared/tone'

const LINE = 'var(--color-border-strong)'
const LOOKS: Record<ShownAgentState, { line: string; wall: string; window?: string; dashed?: boolean; mark?: string }> = {
  working: { line: 'var(--color-info)', wall: 'var(--color-info-subtle)', window: 'var(--color-info)' },
  idle: { line: LINE, wall: 'var(--color-surface-hi)', window: LINE },
  stopped: { line: LINE, wall: 'none', dashed: true },
  unknown: { line: LINE, wall: 'none' },
  suspended: { line: LINE, wall: 'var(--color-surface-hi)', mark: 'M17.5 22v8M22.5 22v8' },
  stuck: { line: 'var(--color-warning)', wall: 'var(--color-warning-subtle)', mark: 'M20 20v7M20 31v.4' },
  quarantined: { line: 'var(--color-danger)', wall: 'var(--color-danger-subtle)', mark: 'M16.5 22.5l7 7M23.5 22.5l-7 7' },
}
const ROOFS = ['M5 16 20 5 35 16', 'M5 16V8h30v8', 'M5 16 35 7v9', 'M5 16v-4h8V6h14v6h8v4']
const HALL = 'M3 16 20 4 37 16'

/** One agent in the street. The words below it say the same. */
export function House({ state, roof, hall = false }: { state: ShownAgentState; roof: number; hall?: boolean }) {
  const { line, wall, window, dashed, mark } = LOOKS[state]
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" className="h-11 w-11 shrink-0" fill="none" stroke={line} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round">
      <g strokeDasharray={dashed ? '3 3' : undefined} fill={wall}>
        <path d={hall ? HALL : ROOFS[roof % ROOFS.length]} />
        <path d="M5 16h30v24H5z" />
      </g>
      {window && <g fill={window} stroke="none">{[[11, 21], [23, 21], [11, 30], [23, 30]].map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width={6} height={5} rx={1} />)}</g>}
      {mark && <path d={mark} strokeWidth={2.5} />}
    </svg>
  )
}
