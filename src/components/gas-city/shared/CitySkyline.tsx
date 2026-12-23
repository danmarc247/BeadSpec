import type { ShownAgentState } from './tone'

export interface SkylineBuilding {
  name: string
  /** The folder is missing. */
  gone?: boolean
  agents: ShownAgentState[]
}

const COLUMNS = 3
const WINDOW = 9
const GAP = 5
const PAD = 7
const WIDTH = COLUMNS * WINDOW + (COLUMNS - 1) * GAP + 2 * PAD
const STREET = 14
const MAX_WINDOWS = 15
const MAX_BUILDINGS = 9

const WINDOWS: Record<ShownAgentState, { fill?: string; stroke?: string; mark?: string }> = {
  working: { fill: 'var(--color-info)' },
  idle: { fill: 'var(--color-border-strong)' },
  stopped: { stroke: 'var(--color-border-strong)' },
  unknown: { stroke: 'var(--color-border-strong)' },
  suspended: { stroke: 'var(--color-fg-subtle)', mark: 'M3.4 3v3M5.6 3v3' },
  stuck: { stroke: 'var(--color-warning)', mark: 'M4.5 2.2v2.6M4.5 6.6v.2' },
  quarantined: { stroke: 'var(--color-danger)', mark: 'M3 3l3 3M6 3l-3 3' },
}

/**
 * The city as a street: one building per rig, one window per agent. A blue
 * window is an agent at work, a grey one is idle, an empty one is not running.
 * A mark says that somebody paused it, that it is stuck, or that it failed. The same facts are always next to it in words, so this is one image.
 */
export function CitySkyline({ buildings, label, height = 96 }: { buildings: SkylineBuilding[]; label: string; height?: number }) {
  const shown = buildings.slice(0, MAX_BUILDINGS)
  const shapes = shown.map((building, index) => {
    const windows = building.agents.slice(0, MAX_WINDOWS)
    const rows = Math.max(1, Math.ceil(windows.length / COLUMNS))
    // Vary the roofs, so that equal rigs still look like a street.
    const tall = PAD * 2 + rows * (WINDOW + GAP) + 8 + (index * 7) % 13
    return { ...building, windows, tall, x: index * (WIDTH + 8) }
  })
  const top = Math.max(60, ...shapes.map(shape => shape.tall)) + 10
  const width = Math.max(1, shapes.length) * (WIDTH + 8)
  return (
    <svg role="img" aria-label={label} viewBox={`-4 0 ${width} ${top + STREET}`} height={height} className="max-w-full shrink-0">
      {shapes.map(({ name, gone, windows, tall, x }) => (
        <g key={name} transform={`translate(${x} ${top - tall})`}>
          <title>{name}</title>
          {!gone && tall % 2 === 0 && <line x1={WIDTH / 2} x2={WIDTH / 2} y1={-8} y2={0} stroke="var(--color-border-strong)" strokeWidth={1.5} />}
          <rect
            width={WIDTH}
            height={tall}
            rx={2}
            fill={gone ? 'none' : 'var(--color-surface-hi)'}
            stroke="var(--color-border-strong)"
            strokeDasharray={gone ? '4 3' : undefined}
          />
          {!gone && windows.map((state, at) => (
            <g key={at} transform={`translate(${PAD + (at % COLUMNS) * (WINDOW + GAP)} ${PAD + 4 + Math.floor(at / COLUMNS) * (WINDOW + GAP)})`}>
              <AgentWindow {...WINDOWS[state]} />
            </g>
          ))}
        </g>
      ))}
      <line x1={-4} x2={width - 4} y1={top} y2={top} stroke="var(--color-border-strong)" strokeWidth={2} />
      <line x1={-4} x2={width - 4} y1={top + 8} y2={top + 8} stroke="var(--color-border-strong)" strokeDasharray="8 6" />
    </svg>
  )
}

function AgentWindow({ fill = 'none', stroke = fill, mark }: { fill?: string; stroke?: string; mark?: string }) {
  return (
    <>
      <rect x={0.5} y={0.5} width={WINDOW - 1} height={WINDOW - 1} rx={2} fill={fill} stroke={stroke} />
      {mark && <path d={mark} stroke={stroke} strokeWidth={1.2} strokeLinecap="round" />}
    </>
  )
}
