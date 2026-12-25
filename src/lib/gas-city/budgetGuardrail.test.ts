import { describe, expect, it } from 'vitest'
import { evaluateBudget, parseBudgetInput, shouldAutoSuspend, todayDateKey } from './budgetGuardrail'

describe('evaluateBudget', () => {
  it('returns off when budget or spend is missing or non-positive', () => {
    expect(evaluateBudget(12, null).status).toBe('off')
    expect(evaluateBudget(12, 0).status).toBe('off')
    expect(evaluateBudget(12, -5).status).toBe('off')
    expect(evaluateBudget(null, 25).status).toBe('off')
    expect(evaluateBudget(Number.NaN, 25).status).toBe('off')
  })

  it('computes ok, warning (>= 80%), and exceeded (>= 100%) thresholds', () => {
    const ok = evaluateBudget(10, 25)
    expect(ok).toMatchObject({ status: 'ok', percentUsed: 40, remainingUsd: 15, overByUsd: 0 })

    const warning = evaluateBudget(20, 25)
    expect(warning).toMatchObject({ status: 'warning', percentUsed: 80, remainingUsd: 5, overByUsd: 0 })

    const atCap = evaluateBudget(25, 25)
    expect(atCap).toMatchObject({ status: 'exceeded', percentUsed: 100, remainingUsd: 0, overByUsd: 0 })

    const overCap = evaluateBudget(30, 25)
    expect(overCap).toMatchObject({ status: 'exceeded', percentUsed: 120, remainingUsd: 0, overByUsd: 5 })
  })
})

describe('shouldAutoSuspend', () => {
  it('triggers only when exceeded, enabled, not paused, and not already suspended today', () => {
    expect(shouldAutoSuspend('/work/city', 'exceeded', true, false, {}, '2026-12-25')).toBe(true)
    expect(shouldAutoSuspend('/work/city', 'exceeded', true, false, { '/work/city': '2026-12-24' }, '2026-12-25')).toBe(true)
    expect(shouldAutoSuspend('/work/city', 'exceeded', true, false, { '/other/city': '2026-12-25' }, '2026-12-25')).toBe(true)
  })

  it('does not trigger when off, ok, warning, disabled, paused, or already suspended today', () => {
    expect(shouldAutoSuspend('/work/city', 'off', true, false, {}, '2026-12-25')).toBe(false)
    expect(shouldAutoSuspend('/work/city', 'ok', true, false, {}, '2026-12-25')).toBe(false)
    expect(shouldAutoSuspend('/work/city', 'warning', true, false, {}, '2026-12-25')).toBe(false)
    expect(shouldAutoSuspend('/work/city', 'exceeded', false, false, {}, '2026-12-25')).toBe(false)
    expect(shouldAutoSuspend('/work/city', 'exceeded', true, true, {}, '2026-12-25')).toBe(false)
    expect(shouldAutoSuspend('/work/city', 'exceeded', true, false, { '/work/city': '2026-12-25' }, '2026-12-25')).toBe(false)
    expect(shouldAutoSuspend('', 'exceeded', true, false, {}, '2026-12-25')).toBe(false)
  })
})

describe('todayDateKey and parseBudgetInput', () => {
  it('formats local YYYY-MM-DD date keys', () => {
    expect(todayDateKey(new Date(2026, 0, 5))).toBe('2026-01-05')
    expect(todayDateKey(new Date(2026, 11, 25))).toBe('2026-12-25')
  })

  it('parses valid USD values, empty strings, and rejects invalid input', () => {
    expect(parseBudgetInput('')).toEqual({ ok: true, value: null })
    expect(parseBudgetInput('   ')).toEqual({ ok: true, value: null })
    expect(parseBudgetInput('$25.50')).toEqual({ ok: true, value: 25.5 })
    expect(parseBudgetInput('12.349')).toEqual({ ok: true, value: 12.35 })
    expect(parseBudgetInput('0').ok).toBe(false)
    expect(parseBudgetInput('-10').ok).toBe(false)
    expect(parseBudgetInput('abc').ok).toBe(false)
  })
})
