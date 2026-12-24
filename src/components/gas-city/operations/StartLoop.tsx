import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { CityFormulaSelection } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { Button } from '../../ui/Button'
import { FormulaPicker, missingInput } from '../dispatch/FormulaPicker'
import { useCityFormulas } from '../formulas/useCityFormulas'
import { GAS_CITY_KEY } from '../useGasCity'

interface Props { path: string; agent: string; rig: string | null }

export function StartLoop(props: Props) {
  const [open, setOpen] = useState(false)
  const [started, setStarted] = useState(false)
  if (open) return <LoopForm {...props} close={done => { setOpen(false); setStarted(done) }} />
  return <div>
    <Button size="sm" onClick={() => setOpen(true)}>Start a loop…</Button>
    {started && <p role="status">Loop started. Review each iteration in Waits &amp; loops.</p>}
  </div>
}

function LoopForm({ path, agent, rig, close }: Props & { close: (started: boolean) => void }) {
  const client = useQueryClient()
  const query = useCityFormulas(path, rig)
  const formulas = query.data?.formulas ?? []
  const [selection, select] = useState<CityFormulaSelection | null>(null)
  const missing = missingInput(formulas.find(item => item.name === selection?.name), selection)
  const start = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: (formula: CityFormulaSelection) => unwrap(commands.startCityLoop(path, agent, rig, formula)),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
      close(true)
    },
  })
  return <div className="space-y-2 rounded-md border border-(--color-border) p-3">
    <p className="break-words">Run up to five iterations with {agent} in {rig ?? path}. Each iteration needs your review. Use non-secret inputs only. They appear in the local command line.</p>
    {query.isPending ? <p>Loading formulas…</p> : query.isError ? <p role="alert">{String(query.error)}</p>
      : !formulas.length ? <p>No formulas available.</p>
      : <fieldset disabled={start.isPending}><FormulaPicker loop formulas={formulas} selection={selection} onChange={select} /></fieldset>}
    {missing && <p>{missing}</p>}
    {start.isError && <p role="alert">{String(start.error)}</p>}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="primary" loading={start.isPending} disabled={!selection || !!missing || query.isError}
        onClick={() => selection && start.mutate(selection)}>Confirm start loop</Button>
      <Button size="sm" disabled={start.isPending} onClick={() => close(false)}>Cancel</Button>
    </div>
  </div>
}
