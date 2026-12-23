import type { CitySummary } from '../../bindings'
import type { ProjectChoice } from './ProjectChoices'

/** Everything in these cities that can be opened: each city itself and its rigs with a work list. */
export function cityProjects(cities: readonly CitySummary[]): ProjectChoice[] {
  return cities.flatMap(city => [
    ...(city.state === 'missing' ? [] : [{ address: city.path, name: city.name, note: 'City' }]),
    ...city.rigs.flatMap(({ name, path, exists, has_beads }) =>
      exists && has_beads && path ? [{ address: path, name, note: `Rig of ${city.name}` }] : []),
  ])
}
