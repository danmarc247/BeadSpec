import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TOKENS } from './tokens'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

describe('design page', () => {
  it('shows every colour, size, distance, corner and shadow of index.css, and nothing that is gone', () => {
    const defined = new Set([...read('src/index.css').matchAll(/^\s*(--(?:color|text|space|control|target|row2?|icon|width|line|radius|shadow)(?:-[a-z0-9-]+)?):/gm)]
      .map(match => match[1]).filter(name => !name.endsWith('--line-height')))
    const shown = [
      ...Object.values(TOKENS.colours).flat().map(name => `--color-${name}`),
      ...TOKENS.text.map(name => `--text-${name}`),
      ...[TOKENS.space, TOKENS.size, TOKENS.width, TOKENS.line, TOKENS.radius, TOKENS.shadow].flatMap(group => Object.keys(group)),
    ]
    expect(shown.sort()).toEqual([...defined].sort())
  })

  it('shows every shared part', () => {
    const page = read('src/demo/design/DesignPage.tsx')
    const parts = readdirSync(join(process.cwd(), 'src/components/ui')).filter(name => /^[A-Z]\w+\.tsx$/.test(name) && !name.includes('.test.'))
    expect(parts.length).toBeGreaterThan(25)
    expect(parts.filter(name => !page.includes(`/ui/${name.replace('.tsx', '')}'`))).toEqual([])
  })
})
