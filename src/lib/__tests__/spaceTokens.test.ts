import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf8')

/** The declarations of the first block with this selector that sets a row height. */
function sizesOf(selector: string): Record<string, string> {
  const start = css.split('\n').reduce((found, line, i, lines) =>
    found >= 0 || line.trim() !== `${selector} {` ? found
      : lines.slice(i, lines.indexOf('}', i)).some(l => l.trim().startsWith('--row-h:')) ? i : found, -1)
  if (start < 0) throw new Error(`No block with sizes for ${selector}`)
  const lines = css.split('\n')
  const block = lines.slice(start, lines.findIndex((line, i) => i > start && /^\s*\}/.test(line))).join('\n')
  return Object.fromEntries([...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(match => [match[1], match[2]]))
}

const pixels = (value: string) => value === '0' ? 0 : Number(/^([\d.]+)rem$/.exec(value)?.[1]) * 16

const base = sizesOf(':root')
const DENSITIES = {
  compact: { ...base, ...sizesOf('[data-density="compact"]') },
  default: base,
  comfortable: { ...base, ...sizesOf('[data-density="comfortable"]') },
}
const touch = { ...base, ...sizesOf('[data-density]') }

const SCALE = [0, 2, 4, 8, 12, 16, 24, 32, 48]
const SPACES = [
  '--space-inline', '--space-control-x', '--space-stack-tight', '--space-stack', '--space-section',
  '--space-panel', '--space-dialog', '--space-page-x', '--space-page-y',
]

describe('tokens for space and size', () => {
  it('has the documented values in the default density', () => {
    expect(SPACES.map(name => pixels(base[name]))).toEqual([8, 12, 4, 12, 24, 16, 24, 24, 16])
    expect(['--control-h-sm', '--control-h', '--control-h-lg', '--target-min'].map(name => pixels(base[name]))).toEqual([24, 32, 40, 24])
    expect(['--icon-sm', '--icon-md', '--icon-lg'].map(name => pixels(base[name]))).toEqual([12, 16, 20])
    expect(['--width-narrow', '--width-normal', '--width-wide'].map(name => pixels(base[name]))).toEqual([640, 880, 1200])
  })

  it.each(Object.entries(DENSITIES))('keeps every space on the scale in the %s density', (_name, tokens) => {
    expect(SPACES.filter(name => !SCALE.includes(pixels(tokens[name])))).toEqual([])
  })

  it.each(Object.entries(DENSITIES))('puts more space between groups than inside them in the %s density', (_name, tokens) => {
    const [tight, stack, section] = ['--space-stack-tight', '--space-stack', '--space-section'].map(name => pixels(tokens[name]))
    expect(tight).toBeLessThan(stack)
    expect(stack).toBeLessThan(section)
  })

  it('never gets smaller from compact to comfortable', () => {
    for (const name of [...SPACES, '--control-h-sm', '--control-h', '--control-h-lg']) {
      const [compact, normal, comfortable] = [DENSITIES.compact, DENSITIES.default, DENSITIES.comfortable].map(tokens => pixels(tokens[name]))
      expect(compact, name).toBeLessThanOrEqual(normal)
      expect(normal, name).toBeLessThanOrEqual(comfortable)
      expect(compact, name).toBeGreaterThan(0)
    }
  })

  it('makes everything that can be pressed at least 44 pixels high with touch', () => {
    for (const name of ['--control-h-sm', '--control-h', '--control-h-lg', '--target-min']) expect(pixels(touch[name]), name).toBeGreaterThanOrEqual(44)
  })
})
