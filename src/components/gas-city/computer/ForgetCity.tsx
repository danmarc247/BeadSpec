import type { CitySummary } from '../../../bindings'
import { useActiveProject } from '../../../hooks/useProject'
import { CommandAction } from '../../cli/CommandAction'
import { folderOf } from '../shared/commands'

/** Takes a city off the list of its computer. The folder stays as it is. */
export function ForgetCity({ city }: { city: Pick<CitySummary, 'name' | 'path'> }) {
  const projectPath = useActiveProject()
  return (
    <CommandAction
      program="gc" command="unregister" place={{ projectPath, cityPath: city.path }} preset={{ args: { 'path or name': folderOf(city.path) } }}
      aria-label={`Forget… (${city.name})`}
      intro={(
        <div className="space-y-2">
          <p>Gas City takes <strong>{city.name}</strong> off its list. If it runs, its agents stop, also in the middle of a step.</p>
          <p>The folder, its issues and its settings stay. The city can be added again later.</p>
        </div>
      )}
    >Forget…</CommandAction>
  )
}
