import type { AgentState } from '../../../bindings'

export interface SkylineBuilding {
  name: string
  /** The folder is missing. */
  gone?: boolean
  agents: AgentState[]
}

const COLUMNS = 3
const WINDOW = 9
const GAP = 5
const PAD = 7
const WIDTH = COLUMNS * WINDOW + (COLUMNS - 1) * GAP + 2 * PAD
const STREET = 14
const MAX_WINDOWS = 15
const MAX_BUILDINGS = 9

const LIGHT: Record<AgentState, string> = {
  working: 'var(--color-warning)',
  idle: 'color-mix(in srgb, var(--color-warning) 35%, var(--color-surface-hi))',
  stopped: 'var(--color-bg)',
  suspended: 'var(--color-bg)',
  quarantined: 'var(--color-danger)',
  unknown: 'var(--color-bg)',
}

/**
 * The city as a street: one building per rig, one window per agent. A bright
 * window is an agent at work, a dim one is idle, a dark one is not running.
 * The same facts are always next to it in words, so this is one image.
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
          {windows.map((state, at) => (
            <rect
              key={at}
              x={PAD + (at % COLUMNS) * (WINDOW + GAP)}
              y={PAD + 4 + Math.floor(at / COLUMNS) * (WINDOW + GAP)}
              width={WINDOW}
              height={WINDOW}
              rx={1}
              fill={gone ? 'none' : LIGHT[state]}
              stroke="var(--color-border-strong)"
              strokeWidth={0.75}
              className={state === 'working' ? 'animate-pulse motion-reduce:animate-none [animation-duration:3s]' : undefined}
            />
          ))}
        </g>
      ))}
      <line x1={-4} x2={width - 4} y1={top} y2={top} stroke="var(--color-border-strong)" strokeWidth={2} />
      <line x1={-4} x2={width - 4} y1={top + 8} y2={top + 8} stroke="var(--color-border-strong)" strokeDasharray="8 6" />
    </svg>
  )
}
