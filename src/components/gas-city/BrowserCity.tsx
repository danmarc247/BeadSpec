import { useQuery } from '@tanstack/react-query'
import { useActiveProject } from '../../hooks/useProject'
import { errorMessage } from '../../lib/errorMessage'
import { getWebCompanionToken } from '../../lib/ipcTransport'
import { createWebTransport } from '../../lib/webTransport'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon, type IconName } from '../ui/Icon'
import { CityDiagram } from './about/CityDiagram'

interface CityInventory {
  name: string
  rigs: string[]
  agents: string[]
  providers: string[]
}

/** One host-approved city. Native discovery also looks outside the project. */
export function BrowserCity() {
  const project = useActiveProject()
  const inventory = useQuery({
    queryKey: ['web-city-overview', project],
    queryFn: () => createWebTransport({ baseUrl: '', token: getWebCompanionToken() })
      .invoke<CityInventory>('webCityOverview', { projectPath: project }),
    enabled: !!project,
    retry: false,
    gcTime: 0,
  })
  if (!project) return <p className="p-5">Open a Gas City project to see its configuration.</p>
  if (inventory.isError) {
    return <ErrorState title="Could not read the city configuration" description={errorMessage(inventory.error)} retry={() => void inventory.refetch()} />
  }
  if (inventory.isPending) return <p role="status" className="p-5">Reading city.toml…</p>
  const city = inventory.data
  return (
    <div className="@container h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-5 p-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="min-w-0 text-lg font-semibold wrap-anywhere">Gas City · {city.name}</h2>
          <Button size="sm" loading={inventory.isFetching} onClick={() => void inventory.refetch()}>Refresh</Button>
        </header>
        <p className="max-w-3xl text-sm text-(--color-fg-muted)">
          Gas City coordinates coding agents across projects. These names come from this project’s <code>city.toml</code>.
          Open the desktop app to see live sessions and agents supplied by packs.
        </p>
        <div className="grid gap-3 @2xl:grid-cols-3">
          <Names title="Rigs" icon="Building" hint="Projects the city manages" names={city.rigs} />
          <Names title="Agents" icon="Bot" hint="Roles that take on issues" names={city.agents} />
          <Names title="Providers" icon="SquareTerminal" hint="Tools that run the agents" names={city.providers} />
        </div>
        <h3 className="font-semibold">How a city handles an issue</h3>
        <CityDiagram />
      </div>
    </div>
  )
}

function Names({ title, icon, hint, names }: { title: string; icon: IconName; hint: string; names: string[] }) {
  return (
    <section aria-label={title} className="min-w-0 rounded-lg border border-(--color-border) bg-(--color-surface) p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Icon name={icon} />{title}<span className="ml-auto tabular-nums">{names.length}</span>
      </h3>
      <p className="mt-1 text-xs text-(--color-fg-muted)">{hint}</p>
      {names.length === 0
        ? <p className="mt-3 text-sm text-(--color-fg-muted)">None listed in city.toml</p>
        : <ul className="mt-3 max-h-60 space-y-1 overflow-y-auto text-sm wrap-anywhere">{names.map(name => <li key={name}>{name}</li>)}</ul>}
    </section>
  )
}
