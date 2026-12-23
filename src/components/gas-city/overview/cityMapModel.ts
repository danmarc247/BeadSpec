import { formatDuration } from '../../../lib/format/duration'
import type { AgentRow, CityRig } from '../../../bindings'
import type { SkylineBuilding } from '../shared/CitySkyline'
import { shownState } from '../shared/tone'

export interface District {
  /** `null` is the city's own place, HQ. */
  rig: string | null
  path: string | null
  exists: boolean
  agents: AgentRow[]
  /** Agents Gas City brings itself, left out of `agents`. */
  helpers: number
}

/** Puts every agent in its rig. Rigs without agents stay visible. */
export function districts(agents: AgentRow[], rigs: CityRig[]): District[] {
  const known = new Set(rigs.map(rig => rig.name))
  const extra = new Set(agents.flatMap(agent => agent.rig && !known.has(agent.rig) ? [agent.rig] : []))
  const places = [
    ...rigs.map(rig => ({ rig: rig.name, path: rig.path, exists: rig.exists })),
    ...[...extra].map(rig => ({ rig, path: null, exists: true })),
    { rig: null, path: null, exists: true },
  ]
  return places
    .map(place => {
      const here = agents.filter(agent => agent.rig === place.rig)
      const own = here.filter(agent => !agent.housekeeping)
      return { ...place, agents: own, helpers: here.length - own.length }
    })
    .filter(district => district.rig !== null || district.agents.length > 0)
}

export function skyline(places: District[], stuck: ReadonlySet<string>): SkylineBuilding[] {
  return places.map(place => ({
    name: place.rig ?? 'HQ',
    gone: !place.exists,
    agents: place.agents.map(agent => shownState(agent, stuck)),
  }))
}

/** "alpha/worker-1" inside the rig alpha is just "worker-1". */
export function shortName(agent: Pick<AgentRow, 'name' | 'rig'>): string {
  return agent.rig && agent.name.startsWith(`${agent.rig}/`) ? agent.name.slice(agent.rig.length + 1) : agent.name
}

export function uptimeText(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  if (minutes < 1) return formatDuration(0)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? `${hours} h ${minutes % 60} min` : formatDuration(seconds * 1000)
}
