import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { CitySummary } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { commands, unwrap } from '../../../ipc'
import { CommandCatalogue } from '../../cli/CommandCatalogue'
import { useCity } from '../shared/cityContext'

export function CommandsTab() {
  const { city, openTab } = useCity()
  return <CityCommands project={useActiveProject()} city={city} onOpenView={openTab} />
}

/** All commands of `gc`, for a city here or for a saved remote one. */
export function CityCommands({ project, city, onOpenView }: { project: string | null; city: CitySummary | null; onOpenView?: (view: string) => void }) {
  const [context, setContext] = useState('')
  // Reads the settings on this computer. No remote city is contacted.
  const saved = useQuery({ queryKey: ['remote-city-contexts'], queryFn: () => unwrap(commands.listRemoteCities()), retry: false, refetchOnWindowFocus: false })
  const contexts = saved.data ?? []
  const chosen = contexts.some(row => row.name === context) ? context : ''
  return (
    <div className="space-y-4">
      <p className="max-w-prose text-sm text-(--color-fg-muted)">Everything that <code>gc</code> can do. You see the exact command before it changes anything.</p>
      {contexts.length > 0 && (
        <label className="flex flex-wrap items-center gap-2 text-sm">Run for
          <select className="rounded-md border border-(--color-border-control) bg-(--color-bg) px-2 py-1 text-(--color-fg)" value={chosen} onChange={event => setContext(event.target.value)}>
            <option value="">{city ? city.name : 'This computer'}</option>
            {contexts.map(row => <option key={row.key} value={row.name}>{row.name} · {row.origin}</option>)}
          </select>
        </label>
      )}
      <CommandCatalogue
        key={`${city?.path}|${chosen}`}
        program="gc"
        place={{ projectPath: project, cityPath: chosen ? null : city?.path ?? null, context: chosen || null }}
        rigs={chosen ? [] : city?.rigs.map(rig => rig.name) ?? []}
        onOpenView={onOpenView}
      />
    </div>
  )
}
