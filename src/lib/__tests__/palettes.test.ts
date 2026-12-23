import { describe, expect, it } from 'vitest'
import {
  OUTCOME_PALETTE,
  PRIORITY_DOT,
  PRIORITY_PALETTE,
  RISK_PALETTE,
  STATUS_PALETTE,
  TONE_CLASSES,
  resolveStatus,
  toneOf,
  type StatusGlyphName,
  type Tone,
} from '../palettes'
import { PRIORITY_SPECS, getPrioritySpec } from '../priority'

const RAW_TAILWIND_COLOR =
  /\b(?:bg|text|border|ring|fill|stroke)-(?:neutral|gray|zinc|slate|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+/

describe('semantic palettes and tone mapping', () => {
  it.each<[string, Tone, StatusGlyphName, string]>([
    ['open', 'neutral', 'Circle', 'Open'],
    ['deferred', 'neutral', 'CircleDashed', 'Deferred'],
    ['in_progress', 'info', 'CircleDot', 'In progress'],
    ['blocked', 'warning', 'CircleSlash', 'Blocked'],
    ['paused', 'warning', 'CirclePause', 'Paused'],
    ['closed', 'success', 'CircleCheck', 'Closed'],
    ['done', 'success', 'CircleCheck', 'Done'],
    // OpenSpec
    ['draft', 'neutral', 'CircleDashed', 'Draft'],
    ['archived', 'neutral', 'CircleDashed', 'Archived'],
    ['not_reviewed', 'neutral', 'Circle', 'Not reviewed'],
    ['complete', 'success', 'CircleCheck', 'Complete'],
    ['accepted', 'success', 'CircleCheck', 'Accepted'],
    // Gas City
    ['idle', 'neutral', 'Circle', 'Idle'],
    ['stopped', 'neutral', 'CircleDashed', 'Stopped'],
    ['working', 'info', 'CircleDot', 'Working'],
    ['active', 'info', 'CircleDot', 'Active'],
    ['running', 'info', 'CircleDot', 'Running'],
    ['live', 'info', 'CircleDot', 'Live'],
    ['succeeded', 'success', 'CircleCheck', 'Succeeded'],
    ['waiting', 'warning', 'CirclePause', 'Waiting'],
    ['stalled', 'warning', 'CircleAlert', 'Stalled'],
    ['crashed', 'danger', 'CircleX', 'Crashed'],
    ['failed', 'danger', 'CircleX', 'Failed'],
    // Checks
    ['not_run', 'neutral', 'CircleDashed', 'Not run'],
    ['passed', 'success', 'CircleCheck', 'Passed'],
    ['warning', 'warning', 'CircleAlert', 'Warning'],
    ['stale', 'warning', 'CircleAlert', 'Stale'],
    ['error', 'danger', 'CircleX', 'Error'],
  ])('maps %s to tone=%s, glyph=%s, label=%s', (status, expectedTone, expectedGlyph, expectedLabel) => {
    const spec = resolveStatus(status)
    expect(spec.tone).toBe(expectedTone)
    expect(spec.glyph).toBe(expectedGlyph)
    expect(spec.label).toBe(expectedLabel)
    expect(toneOf(status)).toBe(expectedTone)
  })

  it('maps unknown statuses to neutral CircleHelp with sentence-case label', () => {
    const spec = resolveStatus('custom_review_state')
    expect(spec.tone).toBe('neutral')
    expect(spec.glyph).toBe('CircleHelp')
    expect(spec.label).toBe('Custom review state')
  })

  it('uses CSS custom property tokens with zero raw Tailwind colour classes', () => {
    const classSets = [
      ...Object.values(TONE_CLASSES),
      ...Object.values(STATUS_PALETTE),
      ...Object.values(PRIORITY_PALETTE),
      ...Object.values(RISK_PALETTE),
      ...Object.values(OUTCOME_PALETTE),
    ]

    for (const set of classSets) {
      for (const value of Object.values(set)) {
        expect(value, `raw Tailwind colour in palette class "${value}"`).not.toMatch(RAW_TAILWIND_COLOR)
        expect(value).not.toContain('text-white')
        expect(value).not.toContain('bg-black')
      }
    }

    for (const dotClass of Object.values(PRIORITY_DOT)) {
      expect(dotClass).not.toMatch(RAW_TAILWIND_COLOR)
    }
  })

  it('keeps legacy STATUS_PALETTE, PRIORITY_PALETTE, RISK_PALETTE, and OUTCOME_PALETTE keys intact', () => {
    for (const key of ['open', 'in_progress', 'blocked', 'closed', 'done', 'paused']) {
      expect(STATUS_PALETTE[key]).toBeDefined()
    }
    for (const key of ['critical', 'high', 'medium', 'low', 'p0', 'p1', 'p2', 'p3', 'p4', '0', '1', '2', '3', '4']) {
      expect(PRIORITY_PALETTE[key]).toBeDefined()
    }
    for (const key of ['critical', 'high', 'medium', 'low', 'unknown'] as const) {
      expect(RISK_PALETTE[key]).toBeDefined()
    }
    for (const key of ['complete', 'done', 'success', 'paused', 'blocked', 'failed', 'error', 'unknown']) {
      expect(OUTCOME_PALETTE[key]).toBeDefined()
    }
  })
})

describe('priority table', () => {
  it('defines P0 through P4 with words and accessible labels', () => {
    expect(PRIORITY_SPECS[0]).toMatchObject({ code: 'P0', word: 'critical', ariaLabel: 'Priority 0, critical' })
    expect(PRIORITY_SPECS[1]).toMatchObject({ code: 'P1', word: 'high', ariaLabel: 'Priority 1, high' })
    expect(PRIORITY_SPECS[2]).toMatchObject({ code: 'P2', word: 'medium', ariaLabel: 'Priority 2, medium' })
    expect(PRIORITY_SPECS[3]).toMatchObject({ code: 'P3', word: 'low', ariaLabel: 'Priority 3, low' })
    expect(PRIORITY_SPECS[4]).toMatchObject({ code: 'P4', word: 'backlog', ariaLabel: 'Priority 4, backlog' })

    expect(PRIORITY_SPECS[0].textClass).toContain('text-(--color-danger-fg)')
    expect(PRIORITY_SPECS[0].textClass).toContain('font-semibold')
    expect(PRIORITY_SPECS[1].textClass).toContain('text-(--color-fg)')
    expect(PRIORITY_SPECS[1].textClass).toContain('font-semibold')
  })

  it('handles out-of-range priority numbers gracefully', () => {
    const fallback = getPrioritySpec(9)
    expect(fallback.code).toBe('P9')
    expect(fallback.ariaLabel).toBe('Priority 9')
  })
})
