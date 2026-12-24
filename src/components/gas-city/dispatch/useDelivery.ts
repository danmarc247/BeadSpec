import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { CityFormulaSelection, DispatchIssue, SendResult } from '../../../bindings'
import { invalidateProjectData } from '../../../hooks/projectInvalidation'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { GAS_CITY_KEY } from '../useGasCity'

export interface Shipment {
  project: string
  city: string
  target: string
  title: string
  formula: CityFormulaSelection | null
  issues: readonly DispatchIssue[]
  /** The convoy that they are in already. */
  convoy?: string
}

export interface Delivery {
  shipment: Shipment
  convoy: string | null
  results: ReadonlyMap<string, SendResult>
  /** Nothing was sent, because the convoy could not be made. */
  error: string | null
  isRunning: boolean
  isStopping: boolean
}

/** Issues without a result, and those that did not arrive. */
export const unsent = ({ shipment, results }: Delivery) => shipment.issues.filter(issue => results.get(issue.id)?.outcome !== 'sent')

/**
 * Sends issues one after another. Gas City has no way to recognise a repeated request, so
 * nothing is repeated without asking what has arrived already.
 */
export function useDelivery() {
  const client = useQueryClient()
  const [delivery, setDelivery] = useState<Delivery | null>(null)
  const isStopped = useRef(false)
  useEffect(() => () => { isStopped.current = true }, [])

  const run = async (shipment: Shipment, known: Pick<Delivery, 'convoy' | 'results'>, issues: readonly DispatchIssue[]) => {
    isStopped.current = false
    let { convoy } = known
    const results = new Map(known.results)
    const show = (state: Partial<Delivery> = {}) =>
      setDelivery({ shipment, convoy, results: new Map(results), error: null, isRunning: true, isStopping: isStopped.current, ...state })
    show()
    try {
      convoy ??= await unwrap(commands.createCityConvoy(shipment.project, shipment.city, shipment.title, shipment.issues.map(issue => issue.id)))
    } catch (error) {
      return show({ error: errorMessage(error), isRunning: false })
    }
    for (const { id } of issues) {
      if (isStopped.current) break
      show()
      try {
        const { project, city, target, formula } = shipment
        const result = formula
          ? commands.sendCityFormula(project, city, target, id, formula)
          : commands.sendIssueToCity(project, city, target, id)
        results.set(id, await unwrap(result))
      } catch (error) {
        results.set(id, { outcome: 'refused', reason: null, message: errorMessage(error) })
      }
    }
    show({ isRunning: false, isStopping: false })
    void invalidateProjectData(client, shipment.project)
    void client.invalidateQueries({ queryKey: [GAS_CITY_KEY] })
  }

  return {
    delivery,
    send: (shipment: Shipment) => void run(shipment, { convoy: shipment.convoy ?? null, results: new Map() }, shipment.issues),
    stop: () => {
      isStopped.current = true
      setDelivery(current => current && { ...current, isStopping: true })
    },
    /** Sends the rest. What gc took without an answer is found out first. */
    retry: async () => {
      if (!delivery || delivery.isRunning) return
      const { shipment, convoy } = delivery
      setDelivery({ ...delivery, isRunning: true, error: null })
      const results = new Map(delivery.results)
      const rest = unsent(delivery)
      let arrived: ReadonlySet<string>
      try {
        const plan = await unwrap(commands.planCityDispatch(shipment.project, null, rest.map(issue => issue.id)))
        arrived = new Set(plan.issues.filter(issue => issue.sent_to === shipment.target).map(issue => issue.id))
      } catch (error) {
        return setDelivery({ ...delivery, error: errorMessage(error) })
      }
      for (const id of arrived) results.set(id, { outcome: 'sent', reason: null, message: null })
      await run(shipment, { convoy, results }, rest.filter(issue => !arrived.has(issue.id)))
    },
  }
}
