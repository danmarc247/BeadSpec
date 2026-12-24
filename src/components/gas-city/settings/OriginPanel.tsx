import { useState } from 'react'
import type { CitySettings, OriginKind } from '../../../bindings'
import { CommandAction } from '../../cli/CommandAction'
import { Pill } from '../shared/StatePill'
import { useCityPlace } from '../shared/cityContext'
import { Fold, Panel } from '../shared/Panel'
import { SearchField } from '../shared/SearchField'
import { findOrigins } from './settingsModel'

const KINDS: Record<OriginKind, string> = { city: 'City', agent: 'Agent', rig: 'Rig', provider: 'Provider' }

/** Which file or pack each value comes from. */
export function OriginPanel({ settings, canRun }: { settings: CitySettings; canRun: boolean }) {
  const [search, setSearch] = useState('')
  const place = useCityPlace()
  const found = findOrigins(settings.origins, search)
  return (
    <Panel title="Where values come from" icon="FileText">
      <div className="space-y-3 p-4 text-sm">
        <p className="text-(--color-fg-muted)">Gas City puts these files together: {settings.files.map(path => path.split(/[/\\]/).pop()).join(', ')}. Packs are added to them. Values of environment variables are hidden.</p>
        <SearchField value={search} onChange={setSearch} label="Find an agent, a setting or a file" />
        {found.length === 0 && <p role="status">{settings.origins.length === 0 ? 'Gas City gave no origins.' : 'Nothing has this text.'}</p>}
        <div className="space-y-2">
          {found.map(({ kind, name, from, values }) => (
            <Fold key={`${kind} ${name}`} open={search.trim() !== '' || undefined} summary={<span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-medium text-(--color-fg)">{KINDS[kind]} {name}</span> from {from}</span>}>
              {values.length === 0 ? <p className="px-4 py-3 text-(--color-fg-muted)">All its values come from {from}.</p> : (
                <dl className="divide-y divide-(--color-border)">
                  {values.map(({ key, value, from: origin, patched }) => (
                    <div key={key} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 px-4 py-2">
                      <dt className="min-w-0 flex-1 basis-40 font-mono text-xs [overflow-wrap:anywhere]">{key}</dt>
                      <dd className="min-w-0 flex-[2] basis-56 [overflow-wrap:anywhere]">
                        {value ?? <span className="text-(--color-fg-muted)">Hidden</span>} <span className="text-xs text-(--color-fg-muted)">{origin}</span> {patched && <Pill tone="info">Patch</Pill>}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </Fold>
          ))}
        </div>
        {canRun && (
          <CommandAction program="gc" command="config explain" place={place} fields={['provider', 'agent', 'rig']} intro={<p>Shows the final values in the words of Gas City. For a provider, it also shows the providers it is based on. The output can contain values of environment variables.</p>}>Explain in detail…</CommandAction>
        )}
      </div>
    </Panel>
  )
}
