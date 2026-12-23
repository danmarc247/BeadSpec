import { useActiveProject } from '../../hooks/useProject'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useCityList } from './useGasCity'

/** Cities and rigs on this computer that are not in the project list yet. */
export function LocalCityProjects({ known, onOpen }: { known: string[]; onOpen: (path: string) => void }) {
  const { data } = useCityList(null)
  const active = useActiveProject()
  const groups = (data?.cities ?? []).map(city => ({
    name: city.name,
    path: city.path,
    projects: [
      { name: `${city.name} (HQ)`, path: city.path, usable: city.state !== 'missing' },
      ...city.rigs.map(rig => ({ name: rig.name, path: rig.path, usable: rig.exists && rig.has_beads })),
    ].flatMap(({ name, path, usable }) => usable && path && !known.includes(path) ? [{ name, path }] : []),
  })).filter(group => group.projects.length > 0)
  if (groups.length === 0) return null
  return (
    <div className="mt-1 max-h-60 overflow-y-auto border-t border-(--color-border) pt-1">
      {groups.map(group => (
        <div key={group.path} role="group" aria-label={`Gas City ${group.name}`}>
          <p className="px-3 pb-0.5 pt-1.5 text-xs text-(--color-fg-muted)">Gas City: {group.name}</p>
          {group.projects.map(project => (
            <Button
              key={project.path}
              variant="ghost"
              size="sm"
              title={project.path}
              onClick={() => onOpen(project.path)}
              className="h-auto w-full justify-between rounded-none px-3 py-1.5 text-(--color-fg)"
            >
              <span className="truncate">{project.name}</span>
              {project.path === active && <Icon name="Check" size="sm" aria-label="Open now" />}
            </Button>
          ))}
        </div>
      ))}
    </div>
  )
}
