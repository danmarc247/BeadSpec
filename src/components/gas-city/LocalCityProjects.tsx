import { Button } from '../ui/Button'
import { useCityList } from './useGasCity'

/** Cities and rigs on this computer that are not in the project list yet. */
export function LocalCityProjects({ known, onOpen }: { known: string[]; onOpen: (path: string) => void }) {
  const { data } = useCityList(null)
  const groups = (data?.cities ?? []).map(city => ({
    name: city.name,
    projects: [
      { name: `${city.name} (HQ)`, path: city.path, usable: city.state !== 'missing' },
      ...city.rigs.map(rig => ({ name: rig.name, path: rig.path, usable: rig.exists && rig.has_beads })),
    ].flatMap(({ name, path, usable }) => usable && path && !known.includes(path) ? [{ name, path }] : []),
  })).filter(group => group.projects.length > 0)
  if (groups.length === 0) return null
  return (
    <div className="mt-1 max-h-60 overflow-y-auto border-t border-(--color-border) pt-1">
      {groups.map(group => (
        <div key={group.name} role="group" aria-label={`Gas City ${group.name}`}>
          <p className="px-3 pb-0.5 pt-1.5 text-xs text-(--color-fg-subtle)">Gas City: {group.name}</p>
          {group.projects.map(project => (
            <Button
              key={project.path}
              variant="ghost"
              size="sm"
              title={project.path}
              onClick={() => onOpen(project.path)}
              className="h-auto w-full justify-start rounded-none px-3 py-1.5 text-(--color-fg)"
            >
              <span className="truncate">{project.name}</span>
            </Button>
          ))}
        </div>
      ))}
    </div>
  )
}
