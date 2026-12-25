import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { CityFormula } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { QuestionDialog } from '../control/QuestionDialog'
import { CitySection, Truncated } from '../shared/CitySection'
import { useCity } from '../shared/cityContext'
import { matches } from '../shared/matches'
import { Fold, Nothing, Panel } from '../shared/Panel'
import { SearchField } from '../shared/SearchField'
import { Term } from '../shared/Term'
import { GAS_CITY_KEY } from '../useGasCity'
import { FormulaEditor } from './FormulaEditor'
import { FormulaRuns } from './FormulaRuns'
import { StartFormula } from './StartFormula'
import { selectClass, useCityFormulas } from './useCityFormulas'
import { WorkflowPickerButton } from '../../workflows/WorkflowPickerButton'

type Open = { kind: 'edit' | 'delete'; path: string; name: string } | { kind: 'new'; path: string } | { kind: 'start'; path: string; formula: CityFormula }

export function FormulasTab() {
  const { city } = useCity()
  const [scope, setScope] = useState('')
  const [open, setOpen] = useState<Open | null>(null)
  const [search, setSearch] = useState('')
  const rig = city.rigs.find(r => r.name === scope)?.name ?? null
  const query = useCityFormulas(city.state === 'running' ? city.path : null, rig)
  if (city.state !== 'running') {
    return <Panel title="Workflow formulas"><Nothing icon="CircleHelp">Connect to a running local city to see its formulas.</Nothing></Panel>
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-(--color-fg-muted)">
        A <Term id="formula">formula</Term> tells agents how to complete a task. It can be started here, or attached to an issue with <strong>Send to Gas City</strong>.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select className={selectClass} aria-label="Formula scope" value={rig ?? ''} onChange={event => setScope(event.target.value)}>
          <option value="">City · {city.name}</option>
          {city.rigs.map(r => <option key={r.name} value={r.name}>Rig · {r.name}</option>)}
        </select>
        <div className="flex flex-wrap items-center gap-2">
          <SearchField label="Search formulas" value={search} onChange={setSearch} />
          <WorkflowPickerButton project={city.path} initialScope="issue" size="sm" />
          {!rig && <Button size="sm" leadingIcon={<Icon name="Plus" size="sm" />} onClick={() => setOpen({ kind: 'new', path: city.path })}>New formula…</Button>}
        </div>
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
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="primary" aria-label={`Preview and start… ${f.name}`} onClick={() => setOpen({ kind: 'start', path: city.path, formula: f })}>Preview and start…</Button>
                      {f.local && <Button size="sm" aria-label={`Edit… ${f.name}`} onClick={() => setOpen({ kind: 'edit', path: city.path, name: f.name })}>Edit…</Button>}
                      {f.local && <Button size="sm" variant="ghost" aria-label={`Delete… ${f.name}`} onClick={() => setOpen({ kind: 'delete', path: city.path, name: f.name })}>Delete…</Button>}
                    </div>
                    {!f.local && !rig && <p className="text-xs text-(--color-fg-muted)">This formula comes from a pack and cannot be edited here.</p>}
                    <Runs name={f.name} rig={rig} />
                  </div>
                </Fold>
              ))}
            </>
          )
        }}
      </CitySection>
      {open?.path === city.path && <Opened open={open} rig={rig} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Runs({ name, rig }: { name: string; rig: string | null }) {
  const [isOpen, setOpen] = useState(false)
  return (
    <div className="space-y-2">
      <Button size="sm" variant="ghost" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} runs of ${name}`} onClick={() => setOpen(!isOpen)}>{isOpen ? 'Hide' : 'Show'} runs</Button>
      {isOpen && <FormulaRuns name={name} rig={rig} />}
    </div>
  )
}

function Opened({ open, rig, onClose }: { open: Open; rig: string | null; onClose: () => void }) {
  const client = useQueryClient()
  switch (open.kind) {
    case 'start': return <StartFormula formula={open.formula} rig={rig} onClose={onClose} />
    case 'new': return <FormulaEditor path={open.path} name={null} onClose={onClose} />
    case 'edit': return <FormulaEditor path={open.path} name={open.name} onClose={onClose} />
    case 'delete': return (
      <QuestionDialog
        question={{
          title: `Delete ${open.name}?`, button: 'Delete formula', isFinal: true,
          text: 'The file of this formula is deleted from the city. Runs that have started keep their steps. If a pack has a formula with the same name, that one is used again.',
        }}
        command={null} onClose={onClose}
        onConfirm={async () => {
          await unwrap(commands.deleteCityFormula(open.path, open.name))
          void client.invalidateQueries({ queryKey: [GAS_CITY_KEY, 'formulas'] })
          onClose()
        }}
      />
    )
  }
}
