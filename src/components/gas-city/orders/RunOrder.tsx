import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { OrderRow, OrderRun } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { baseName, runCommand, runQuestion } from '../control/cityActions'
import { QuestionDialog } from '../control/QuestionDialog'
import { BeadButton } from '../shared/BeadButton'
import { useCity } from '../shared/cityContext'
import { GAS_CITY_KEY } from '../useGasCity'

/** Runs an order now, after a question, and shows what came of it. gc keeps no record of a script run by hand. */
export function RunOrder({ order, onClose }: { order: OrderRow; onClose: () => void }) {
  const { city } = useCity()
  const client = useQueryClient()
  const [result, setResult] = useState<OrderRun | null>(null)
  if (!result) {
    return (
      <QuestionDialog
        question={runQuestion(order)} command={runCommand(city.path, order)} onClose={onClose}
        onConfirm={async () => {
          setResult(await unwrap(commands.runCityOrder(city.path, baseName(order), order.rig, order.formula !== null)))
          void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
        }}
      />
    )
  }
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
