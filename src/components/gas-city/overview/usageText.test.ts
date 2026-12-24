import { describe, expect, it } from 'vitest'
import { runCostText } from './usageText'

describe('the cost of a run', () => {
  const usage = { model_calls: 2, input_tokens: 1210, output_tokens: 303, cache_tokens: 0, compute_seconds: 12, cost_usd: 0.42, unpriced: 0 }
  it('names cost and tokens, and calls without a price', () => {
    expect(runCostText(usage)).toBe('Cost $0.42, tokens in and out 1.2K / 303')
    expect(runCostText({ ...usage, unpriced: 1 })).toContain('$0.42 and 1 call without a price')
  })
  it('does not turn a missing number into zero', () => {
    expect(runCostText(undefined)).toBe('Cost not known')
    expect(runCostText({ ...usage, model_calls: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 })).toBe('Cost not known')
  })
})
