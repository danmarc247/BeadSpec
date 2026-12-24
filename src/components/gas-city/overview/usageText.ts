import type { UsageWindow } from '../../../bindings'

const compactFormat = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 })
const moneyFormat = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })
export const compact = (value: number | null) => value === null ? '?' : compactFormat.format(value)
export const money = (value: number | null) => value === null ? '?' : moneyFormat.format(value)

export const costText = ({ cost_usd, unpriced }: Pick<UsageWindow, 'cost_usd' | 'unpriced'>) =>
  unpriced > 0 ? `${money(cost_usd)} and ${unpriced} ${unpriced === 1 ? 'call' : 'calls'} without a price` : money(cost_usd)

export const tokenText = ({ input_tokens, output_tokens }: Pick<UsageWindow, 'input_tokens' | 'output_tokens'>) =>
  `${compact(input_tokens)} / ${compact(output_tokens)}`

/** The cost of one run. gc reports it only for agents whose usage it can read. */
export function runCostText(usage: UsageWindow | undefined): string {
  // gc also lists a run by its working time alone, with zero for all the rest.
  if (!usage || usage.model_calls === 0) return 'Cost not known'
  return `Cost ${costText(usage)}, tokens in and out ${tokenText(usage)}`
}
