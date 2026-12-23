import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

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

function extractBlock(css: string, selector: string): string {
  const idx = css.indexOf(selector)
  if (idx === -1) throw new Error(`Missing CSS block for ${selector}`)
  const start = css.indexOf('{', idx)
  let depth = 0
  for (let i = start; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') {
      depth--
      if (depth === 0) return css.slice(start + 1, i)
    }
  }
  throw new Error(`Unterminated CSS block for ${selector}`)
}

function parseColorTokens(block: string): Record<string, string> {
  const tokens: Record<string, string> = {}
  const pattern = /--color-([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(block)) !== null) {
    tokens[match[1]] = match[2].toLowerCase()
  }
  return tokens
}

interface ContrastPair {
  fg: string
  bg: string
  min: number
}

function buildContrastPairs(): ContrastPair[] {
  const pairs: ContrastPair[] = []
  const textTokens = ['fg', 'fg-muted', 'fg-subtle']
  const planes = ['bg', 'surface', 'surface-hi', 'surface-active', 'surface-raised', 'accent-subtle']

  for (const fg of textTokens) {
    for (const bg of planes) {
      pairs.push({ fg, bg, min: 4.5 })
    }
  }

  for (const bg of ['bg', 'surface', 'surface-raised']) {
    pairs.push({ fg: 'fg-faint', bg, min: 3 })
  }

  for (const bg of ['bg', 'surface', 'surface-hi', 'surface-raised', 'accent-subtle']) {
    pairs.push({ fg: 'accent-text', bg, min: 4.5 })
    pairs.push({ fg: 'border-control', bg, min: 3 })
  }

  pairs.push(
    { fg: 'accent-fg', bg: 'accent', min: 4.5 },
    { fg: 'accent-fg', bg: 'accent-hover', min: 4.5 },
    { fg: 'accent-fg', bg: 'danger-solid', min: 4.5 },
  )

  for (const tone of ['info', 'success', 'warning', 'danger']) {
    for (const bg of ['bg', 'surface', 'surface-hi', 'surface-raised']) {
      pairs.push({ fg: tone, bg, min: 3 })
      pairs.push({ fg: `${tone}-fg`, bg, min: 4.5 })
    }
    pairs.push(
      { fg: `${tone}-fg`, bg: `${tone}-subtle`, min: 4.5 },
      { fg: 'fg', bg: `${tone}-subtle`, min: 4.5 },
      { fg: tone, bg: `${tone}-subtle`, min: 3 },
    )
  }

  return pairs
}

const indexCss = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8')
const darkBlock = extractBlock(indexCss, '@theme')
const lightBlock = extractBlock(indexCss, '[data-theme="light"]')
const themes = {
  dark: parseColorTokens(darkBlock),
  light: parseColorTokens(lightBlock),
} as const
const pairs = buildContrastPairs()

describe('design token WCAG contrast', () => {
  it('verifies all 156 required contrast pairs across dark and light themes', () => {
    expect(pairs.length * 2).toBe(156)
  })

  for (const themeName of ['dark', 'light'] as const) {
    it(`passes every text (>=4.5:1) and non-text (>=3:1) pair in ${themeName} theme`, () => {
      const palette = themes[themeName]
      const failures: string[] = []

      for (const { fg, bg, min } of pairs) {
        const fgHex = palette[fg]
        const bgHex = palette[bg]
        if (!fgHex || !bgHex) {
          failures.push(`${themeName}: missing token ${!fgHex ? fg : bg}`)
          continue
        }
        const ratio = contrastRatio(fgHex, bgHex)
        if (ratio < min) {
          failures.push(`${themeName}: ${fg} (${fgHex}) on ${bg} (${bgHex}) = ${ratio.toFixed(2)}:1 (< ${min}:1)`)
        }
      }

      expect(failures, failures.join('\n')).toEqual([])
    })
  }

  it('declares Inter Variable matching @fontsource-variable/inter', () => {
    expect(darkBlock).toContain("--font-sans: 'Inter Variable'")
    expect(darkBlock).not.toContain('InterVariable')
  })

  it('defines container query thresholds, density variables, and type scale tokens', () => {
    for (const token of [
      '--text-2xs:',
      '--text-sm:',
      '--container-compact: 30rem;',
      '--container-regular: 42rem;',
      '--container-wide: 64rem;',
      '--container-ultra: 96rem;',
      '--radius-sm:',
      '--radius-md:',
      '--radius-lg:',
      '--radius-xl:',
      '--shadow-popover:',
      '--shadow-dialog:',
    ]) {
      expect(darkBlock, `expected @theme to define ${token}`).toContain(token)
    }

    for (const rule of [
      '--row-h:',
      '--row2-h:',
      '--control-h:',
      '--nav-h:',
      '--gutter:',
      '--dur-1:',
      '--dur-2:',
      '--dur-3:',
      'prefers-reduced-motion: reduce',
      'prefers-contrast: more',
      'forced-colors: active',
      'pointer: coarse',
    ]) {
      expect(indexCss, `expected src/index.css to contain ${rule}`).toContain(rule)
    }
  })
})
