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

const PLANES = ['bg', 'surface', 'surface-hi', 'surface-active', 'surface-raised', 'accent-subtle']

/** Everything drawn in the accent. "Working on now" in Progress has an accent of its own. */
function accentPairs(planes: string[]): ContrastPair[] {
  return [
    ...planes.flatMap(bg => [{ fg: 'accent-text', bg, min: 4.5 }, { fg: 'accent', bg, min: 3 }]),
    { fg: 'accent-fg', bg: 'accent', min: 4.5 },
    { fg: 'accent-fg', bg: 'accent-hover', min: 4.5 },
  ]
}

function buildContrastPairs(): ContrastPair[] {
  const pairs: ContrastPair[] = accentPairs(PLANES)

  for (const bg of PLANES) {
    for (const fg of ['fg', 'fg-muted', 'fg-subtle']) pairs.push({ fg, bg, min: 4.5 })
    pairs.push({ fg: 'border-control', bg, min: 3 })
  }
  for (const bg of ['bg', 'surface', 'surface-raised']) pairs.push({ fg: 'fg-faint', bg, min: 3 })

  // Secondary buttons on a menu or dialog get this fill when the pointer is on them.
  pairs.push(
    { fg: 'fg', bg: 'border-strong', min: 4.5 },
    { fg: 'danger-solid-fg', bg: 'danger-solid', min: 4.5 },
  )

  for (const tone of ['info', 'success', 'warning', 'danger']) {
    for (const bg of PLANES) {
      pairs.push({ fg: tone, bg, min: 3 }, { fg: `${tone}-fg`, bg, min: 4.5 })
    }
    pairs.push(
      { fg: `${tone}-fg`, bg: `${tone}-subtle`, min: 4.5 },
      { fg: 'fg', bg: `${tone}-subtle`, min: 4.5 },
      { fg: 'fg-muted', bg: `${tone}-subtle`, min: 4.5 },
      { fg: tone, bg: `${tone}-subtle`, min: 3 },
    )
  }

  for (const chart of ['done', 'active', 'stuck']) {
    for (const bg of ['bg', 'surface']) pairs.push({ fg: `chart-${chart}`, bg, min: 3 })
  }

  return pairs
}

function failures(palette: Record<string, string>, pairs: ContrastPair[]): string[] {
  return pairs.flatMap(({ fg, bg, min }) => {
    const [front, back] = [palette[fg], palette[bg]]
    if (!front || !back) return [`missing token ${front ? bg : fg}`]
    const ratio = contrastRatio(front, back)
    return ratio < min ? [`${fg} (${front}) on ${bg} (${back}) = ${ratio.toFixed(2)}:1 (< ${min}:1)`] : []
  })
}

const indexCss = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8')
const darkBlock = extractBlock(indexCss, '@theme')
const lightBlock = extractBlock(indexCss, '[data-theme="light"]')
const dark = parseColorTokens(darkBlock)
const light = parseColorTokens(lightBlock)
// OLED black only names what differs from the dark theme.
const oled = { ...dark, ...parseColorTokens(extractBlock(indexCss, '[data-theme="oled"]')) }
const cream = parseColorTokens(extractBlock(indexCss, '[data-theme="cream"]'))
const pairs = buildContrastPairs()

describe('design token WCAG contrast', () => {
  it('checks every pair the design allows', () => {
    expect(pairs).toHaveLength(113)
  })

  it.each([['dark', dark], ['oled', oled], ['light', light], ['cream', cream]])('text has 4.5:1 and signs have 3:1 in the %s theme', (_name, palette) => {
    expect(failures(palette, pairs)).toEqual([])
  })

  it.each([['light', light], ['cream', cream]])('the %s theme sets every colour of the dark one', (_name, palette) => {
    expect(Object.keys(palette).sort()).toEqual(Object.keys(dark).sort())
  })

  it('OLED black has a black canvas, and every plane is darker than in the dark theme', () => {
    expect(oled.bg).toBe('#000000')
    for (const plane of PLANES) expect(relativeLuminance(oled[plane]), plane).toBeLessThan(relativeLuminance(dark[plane]))
  })

  it.each([
    ['dark', dark, '.progress-now {'],
    ['oled', oled, '.progress-now {'],
    ['light', light, '[data-theme="cream"] .progress-now {'],
    ['cream', cream, '[data-theme="cream"] .progress-now {'],
  ])('"Working on now" keeps its vivid blue readable in the %s theme', (_name, palette, selector) => {
    const now = parseColorTokens(extractBlock(indexCss, `\n${selector}`))
    expect(Object.keys(now)).toContain('accent')
    const own = { ...palette, ...now }
    // Its accent is a fill, a ring and a border. Words use accent-text.
    const used = accentPairs(['surface-raised', 'accent-subtle']).filter(pair => pair.fg !== 'accent')
    expect(failures(own, [
      ...used,
      { fg: 'fg', bg: 'accent-subtle', min: 4.5 },
      { fg: 'fg-muted', bg: 'accent-subtle', min: 4.5 },
    ])).toEqual([])
  })

  it('paper always gets the light colours, also when the app is dark', () => {
    const print = parseColorTokens(extractBlock(indexCss.slice(indexCss.indexOf('@media print')), ':root'))
    const onPaper = { ...dark, ...print }
    const words = pairs.filter(({ fg, bg, min }) =>
      min === 4.5 && /^(fg|accent|info|success|warning|danger)/.test(fg) && !['surface-active', 'border-strong'].includes(bg))
    expect(failures(onPaper, words)).toEqual([])
  })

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
      '--shadow-panel:',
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
      '--shell-gap:',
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

  it('reads at 14 px, and compact keeps the sizes from before', () => {
    expect(darkBlock).toContain('--text-sm: 0.875rem;')
    const compact = extractBlock(indexCss, '\n[data-density="compact"]')
    for (const size of ['--text-sm: 0.8125rem;', '--text-xs: 0.75rem;', '--row-h: 2rem;', '--control-h: 1.75rem;']) {
      expect(compact).toContain(size)
    }
  })
})
