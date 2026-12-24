import { useId, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { OrderRow, OrderRun } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { baseName, runCommand, runQuestion } from '../control/cityActions'
import { QuestionDialog } from '../control/QuestionDialog'
import { useCityFormulas } from '../formulas/useCityFormulas'
import { missingValue, VariableFields } from '../formulas/VariableFields'
import { BeadButton } from '../shared/BeadButton'
import { useCity } from '../shared/cityContext'
import { GAS_CITY_KEY } from '../useGasCity'
import { orderVariables, readArguments } from './orderArguments'

/** Runs an order now, after a question, and shows what came of it. gc keeps no record of a script run by hand. */
export function RunOrder({ order, onClose }: { order: OrderRow; onClose: () => void }) {
  const [result, setResult] = useState<OrderRun | null>(null)
  return result ? <Result order={order} result={result} onClose={onClose} /> : <Ask order={order} onResult={setResult} onClose={onClose} />
}

function Ask({ order, onResult, onClose }: { order: OrderRow; onResult: (result: OrderRun) => void; onClose: () => void }) {
  const { city } = useCity()
  const client = useQueryClient()
  const id = useId()
  const [vars, setVars] = useState<Record<string, string>>({})
  const [others, setOthers] = useState('')
  const declared = useQuery({
    queryKey: [GAS_CITY_KEY, 'order-arguments', city.path, order.name],
    queryFn: () => unwrap(commands.listOrderArguments(city.path, baseName(order), order.rig)),
    retry: false, staleTime: 0,
  })
  const formulas = useCityFormulas(order.formula ? city.path : null, order.rig)
  const isReading = declared.isPending || (order.formula !== null && formulas.isPending)
  const variables = orderVariables(declared.data ?? [], formulas.data?.formulas.find(({ name }) => name === order.formula)?.variables ?? [])
  const extra = readArguments(others)
  const all = { ...vars, ...extra.vars }
  const missing = missingValue(variables, all)
  return (
    <QuestionDialog
      question={runQuestion(order)} command={runCommand(city.path, order, all)} disabled={isReading || missing !== null || extra.problem !== null} onClose={onClose}
      onConfirm={async () => {
        onResult(await unwrap(commands.runCityOrder(city.path, baseName(order), order.rig, order.formula !== null, all)))
        void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
      }}
    >
      {isReading ? <p role="status" className="text-xs text-(--color-fg-muted)">Reading the arguments…</p> : (
        <>
          {declared.error && <p role="alert" className="break-words text-xs text-(--color-danger-fg)">The arguments of this order could not be read: {errorMessage(declared.error)}</p>}
          <VariableFields variables={variables} vars={vars} onChange={setVars} />
          {!order.formula && (
            <Field id={id} label={variables.length > 0 ? 'Other arguments' : 'Arguments'} helper="Optional. One per line, as name=value. The script receives them as environment variables." error={extra.problem ?? undefined}>
              <textarea id={id} rows={2} value={others} onChange={event => setOthers(event.target.value)} className="w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-1.5 font-mono text-sm text-(--color-fg)" />
            </Field>
          )}
          <p className="text-xs text-(--color-fg-muted)">Arguments are visible in the process list of this computer. Do not enter passwords or tokens.</p>
        </>
      )}
    </QuestionDialog>
  )
}

function Result({ order, result, onClose }: { order: OrderRow; result: OrderRun; onClose: () => void }) {
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <Dialog.Content aria-describedby={undefined} data-tour="gas-city-order-result">
        <Dialog.Header>{order.formula ? `${order.name} has started` : `${order.name} has finished`}</Dialog.Header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4 text-sm">
          {order.formula
            ? <p>{result.agent ? <>The work was given to <strong className="font-medium">{result.agent}</strong>. It starts when the agent is free.</> : 'The work was handed out. It starts when an agent is free.'}</p>
            : <p>{result.output ? 'The script wrote:' : 'The script wrote nothing and reported no error.'}</p>}
          {result.run && <p className="flex min-w-0"><BeadButton bead={result.run} label={`Run ${result.run.id}`} /></p>}
          {result.output && (
            <pre className="max-h-72 select-text overflow-auto whitespace-pre-wrap rounded-md border border-(--color-border) bg-(--color-bg) px-3 py-2 font-mono text-xs [overflow-wrap:anywhere]">{result.output}</pre>
          )}
        </div>
        <Dialog.Footer><Button variant="primary" onClick={onClose}>Close</Button></Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
