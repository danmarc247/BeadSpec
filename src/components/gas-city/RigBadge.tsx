import { useSetAppState } from '../../contexts/HashStateContext'
import { useActiveProject } from '../../hooks/useProject'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useProjectCity } from './useGasCity'

/** Says that the open project belongs to a Gas City, and opens it. */
export function RigBadge() {
  const { data } = useProjectCity(useActiveProject())
  const setState = useSetAppState()
  const city = data?.matches[0]
  if (!city) return null
  const more = data!.matches.length - 1
  const others = more > 0 ? ` and ${more} more` : ''
  const label = city.rig_name ? `Rig of ${city.city_name}` : data!.role === 'city' ? 'Gas City HQ' : `In ${city.city_name}`
  return (
    <Button
      size="xs"
      variant="secondary"
      title={`${label}. Show the city.`}
      aria-label={label + others}
      leadingIcon={<Icon name="Building2" size="sm" />}
      onClick={() => setState({ view: 'gascity', gasCity: more > 0 ? undefined : city.city_path, gasCityTab: undefined })}
      className="max-w-48 text-(--color-fg-muted)"
    >
      <span className="truncate max-xl:hidden">{label}{others}</span>
    </Button>
  )
}
