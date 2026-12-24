import { useState } from 'react'
import { Button } from '../../ui/Button'
import { CitySection, Truncated } from '../shared/CitySection'
import { CopyCommand } from '../shared/CopyCommand'
import { useCity } from '../shared/cityContext'
import { gcCommand } from '../shared/commands'
import { matches } from '../shared/matches'
import { Fold, Nothing, Panel } from '../shared/Panel'
import { SearchField } from '../shared/SearchField'
import { Term } from '../shared/Term'
import { FormulaEditor } from './FormulaEditor'
import { selectClass, useCityFormulas } from './useCityFormulas'

export function FormulasTab() {
  const { city } = useCity()
  const [scope, setScope] = useState('')
  const [editing, setEditing] = useState<{ path: string; name: string } | null>(null)
  const [search, setSearch] = useState('')
  const rig = city.rigs.find(r => r.name === scope)?.name ?? null
  const query = useCityFormulas(city.state === 'running' ? city.path : null, rig)
  if (city.state !== 'running') {
    return <Panel title="Workflow formulas"><Nothing icon="CircleHelp">Connect to a running local city to see its formulas.</Nothing></Panel>
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-(--color-fg-muted)">
        A <Term id="formula">formula</Term> tells agents how to complete a task. Open an issue and choose <strong>Send to Gas City</strong> to attach one.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select className={selectClass} aria-label="Formula scope" value={rig ?? ''} onChange={event => setScope(event.target.value)}>
          <option value="">City · {city.name}</option>
          {city.rigs.map(r => <option key={r.name} value={r.name}>Rig · {r.name}</option>)}
        </select>
        <SearchField label="Search formulas" value={search} onChange={setSearch} />
      </div>
      <CitySection query={query} what="formulas">
        {({ formulas, info, total }) => {
          const found = formulas.filter(f => matches(search, f.name, f.description, ...f.variables.map(v => v.name)))
          return (
            <>
              <Truncated shown={formulas.length} total={total} what="formulas" />
              {found.length === 0 && <Nothing icon="CircleHelp">{info.partial ? 'No formulas found in the available results.' : search ? 'No formulas match this search.' : 'No workflow formulas in this scope.'}</Nothing>}
              {found.map(f => (
                <Fold key={f.name} summary={<span className="min-w-0"><strong className="break-all text-(--color-fg)">{f.name}</strong> · {f.variables.length} {f.variables.length === 1 ? 'input' : 'inputs'}
                  {f.description && <span className="mt-1 block break-words">{f.description}</span>}</span>}>
                  <div className="space-y-3 p-4 text-sm">
                    {f.variables.length > 0 && (
                      <dl className="divide-y divide-(--color-border)">
                        {f.variables.map(v => (
                          <div key={v.name} className="break-words py-2">
                            <dt className="font-medium">{v.name} · {v.default_value !== null ? `Default: ${v.default_value}` : v.required ? 'Required' : 'Optional'}</dt>
                            <dd className="text-(--color-fg-muted)">{v.description} {v.choices.length > 0 && `Choices: ${v.choices.join(', ')}`}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {!rig && <Button size="sm" onClick={() => setEditing({ path: city.path, name: f.name })}>Edit city source…</Button>}
                    <CopyCommand label="Inspect the compiled steps" command={gcCommand(city.path, ...(rig ? ['--rig', rig] : []), 'formula', 'show', f.name)} />
                  </div>
                </Fold>
              ))}
            </>
          )
        }}
      </CitySection>
      {editing?.path === city.path && <FormulaEditor path={city.path} name={editing.name} onClose={() => setEditing(null)} />}
    </div>
  )
}
