import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ACTIVE_FILTER_PALETTE,
  LABEL_CHIP_PALETTE,
  OUTCOME_PALETTE,
  PRIORITY_DOT,
  PRIORITY_PALETTE,
  RISK_PALETTE,
  STATUS_PALETTE,
  TONE_CLASSES,
  resolveStatus,
  toneOf,
  type PaletteClassSet,
  type StatusGlyphName,
  type Tone,
} from '../palettes'
import { PRIORITY_SPECS, getPrioritySpec } from '../priority'

const RAW_TAILWIND_COLOR =
  /\b(?:bg|text|border|ring|fill|stroke)-(?:neutral|gray|zinc|slate|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+/

function relativeLuminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255)
    .map((channel) =>
      channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4),
    )
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

function parseThemeTokens(css: string, selector: string): Record<string, string> {
  const idx = css.indexOf(selector)
  const start = css.indexOf('{', idx)
  let depth = 0
  let end = css.length
  for (let i = start; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') {
      depth--
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  const block = css.slice(start + 1, end)
  const tokens: Record<string, string> = {}
  const pattern = /--color-([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(block)) !== null) {
    tokens[match[1]] = match[2].toLowerCase()
  }
  return tokens
}

function extractColorToken(utilityClass: string, prefix: 'bg' | 'text'): string {
  const match = utilityClass.match(new RegExp(`${prefix}-\\(--color-([a-z0-9-]+)\\)`))
  if (!match) {
    throw new Error(`Expected ${prefix}-(--color-*) token in "${utilityClass}"`)
  }
  return match[1]
}

describe('semantic palettes and tone mapping', () => {
  it.each<[string, Tone, StatusGlyphName, string]>([
    ['open', 'neutral', 'Circle', 'Open'],
    ['deferred', 'neutral', 'CircleDashed', 'Deferred'],
    ['in_progress', 'info', 'CircleDot', 'In progress'],
    ['blocked', 'warning', 'CircleSlash', 'Blocked'],
    ['paused', 'neutral', 'CirclePause', 'Paused'],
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
    ['waiting', 'neutral', 'CircleDashed', 'Waiting'],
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

  it('keeps amber for what a person must act on or what is stuck', () => {
    const amber = (palette: Record<string, PaletteClassSet>) =>
      Object.entries(palette).filter(([, classes]) => Object.values(classes).some(value => value.includes('warning'))).map(([key]) => key)
    expect(amber(STATUS_PALETTE)).toEqual(['blocked'])
    expect(amber(OUTCOME_PALETTE)).toEqual(['blocked'])
    expect(amber(PRIORITY_PALETTE)).toEqual([])
    expect(amber(RISK_PALETTE)).toEqual([])
  })

  it('maps unknown statuses to neutral CircleHelp with sentence-case label', () => {
    const spec = resolveStatus('custom_review_state')
    expect(spec.tone).toBe('neutral')
    expect(spec.glyph).toBe('CircleHelp')
    expect(spec.label).toBe('Custom review state')
  })

  it('uses CSS custom property tokens with zero raw Tailwind colour classes', () => {
    const classSets: PaletteClassSet[] = [
      ...Object.values(TONE_CLASSES),
      ...Object.values(STATUS_PALETTE),
      ...Object.values(PRIORITY_PALETTE),
      ...Object.values(RISK_PALETTE),
      ...Object.values(OUTCOME_PALETTE),
      LABEL_CHIP_PALETTE,
      ACTIVE_FILTER_PALETTE,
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

  it('achieves WCAG AA >= 4.5:1 text contrast for EVERY status, label, priority, risk, outcome, and filter palette in every theme', () => {
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8')
    const themes = {
      dark: parseThemeTokens(css, '@theme'),
      oled: { ...parseThemeTokens(css, '@theme'), ...parseThemeTokens(css, '[data-theme="oled"]') },
      light: parseThemeTokens(css, '[data-theme="light"]'),
      cream: parseThemeTokens(css, '[data-theme="cream"]'),
    } as const

    const namedPalettes: Array<[string, Record<string, PaletteClassSet>]> = [
      ['TONE_CLASSES', TONE_CLASSES],
      ['STATUS_PALETTE', STATUS_PALETTE],
      ['PRIORITY_PALETTE', PRIORITY_PALETTE],
      ['RISK_PALETTE', RISK_PALETTE],
      ['OUTCOME_PALETTE', OUTCOME_PALETTE],
      ['CHIP_PALETTES', { label: LABEL_CHIP_PALETTE, activeFilter: ACTIVE_FILTER_PALETTE }],
    ]

    const failures: string[] = []
    for (const themeName of ['dark', 'oled', 'light', 'cream'] as const) {
      const tokens = themes[themeName]
      for (const [group, entries] of namedPalettes) {
        for (const [key, set] of Object.entries(entries)) {
          const textToken = extractColorToken(set.text, 'text')
          const bgToken = extractColorToken(set.bg, 'bg')
          const textHex = tokens[textToken]
          const bgHex = tokens[bgToken]
          if (!textHex || !bgHex) {
            failures.push(`${themeName} ${group}.${key}: missing hex for ${textToken} or ${bgToken}`)
            continue
          }
          const ratio = contrastRatio(textHex, bgHex)
          if (ratio < 4.5) {
            failures.push(
              `${themeName} ${group}.${key}: ${textToken} (${textHex}) on ${bgToken} (${bgHex}) = ${ratio.toFixed(2)}:1 (< 4.5:1)`,
            )
          }
        }
      }
    }

    expect(failures, failures.join('\n')).toEqual([])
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
