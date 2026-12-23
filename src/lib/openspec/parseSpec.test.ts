import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fenceMask, parseDeltaSpec, parseMainSpec, splitLines, type Requirement } from './parseSpec'

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8')
const root = join(process.cwd(), 'openspec')

function specFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return specFiles(path)
    return entry.name === 'spec.md' ? [path] : []
  })
}

/** Holds for any file: positions, text and examples describe the same lines. */
function expectConsistent(text: string, requirements: Requirement[]) {
  const lines = splitLines(text)
  for (const requirement of requirements) {
    const { start, end } = requirement.range
    expect(lines.slice(start, end).join('\n')).toBe(requirement.text)
    const block = lines.slice(start, end)
    const mask = fenceMask(block)
    expect(requirement.scenarios).toHaveLength(block.filter((line, i) => !mask[i] && /^####\s/.test(line)).length)
    for (const scenario of requirement.scenarios) {
      expect(lines[scenario.range.start]).toContain(scenario.name)
      expect(scenario.range.end).toBeLessThanOrEqual(end)
    }
  }
}

describe('this repository’s own files', () => {
  const deltas = specFiles(join(root, 'changes'))
  const specs = specFiles(join(root, 'specs'))

  it.each(deltas.map(path => [path.slice(root.length + 1), path]))('reads %s', (_, path) => {
    const text = readFileSync(path, 'utf8')
    const delta = parseDeltaSpec(text)
    const lines = splitLines(text)
    const mask = fenceMask(lines)
    const headings = lines.filter((line, i) => !mask[i] && /^### Requirement:/.test(line))
    expect(delta.requirements.length).toBe(headings.length)
    expect(delta.requirements.length).toBeGreaterThan(0)
    expect(delta.problems).toEqual([])
    expectConsistent(text, delta.requirements)
    for (const requirement of delta.requirements) {
      expect(requirement.rule).not.toBe('')
      if (requirement.operation !== 'removed') {
        expect(requirement.scenarios.length).toBeGreaterThan(0)
        for (const scenario of requirement.scenarios) {
          const keywords = scenario.lines.map(line => line.keyword)
          expect(keywords.includes('when') || keywords.includes('given')).toBe(true)
          expect(keywords).toContain('then')
        }
      }
    }
  })

  it.each(specs.map(path => [path.slice(root.length + 1), path]))('reads %s', (_, path) => {
    const text = readFileSync(path, 'utf8')
    const spec = parseMainSpec(text)
    expect(spec.requirements.length).toBeGreaterThan(0)
    expectConsistent(text, spec.requirements)
    // The CLI only sees requirements below this heading.
    expect(spec.requirements.every(r => r.recognised)).toBe(/^## Requirements/m.test(text))
  })
})

describe('odd input', () => {
  const text = fixture('odd-delta.md')
  const delta = parseDeltaSpec(text)
  const named = (name: string) => delta.requirements.find(r => r.name === name)!

  interface Recorded {
    operation: string
    rename?: { from: string; to: string }
    requirement?: { name: string; scenarios: Array<{ name: string }> }
  }
  const recorded = (JSON.parse(fixture('odd-show.json')) as { deltas: Recorded[] }).deltas

  it('finds the same requirements and examples as `openspec show --json`', () => {
    const expected = recorded.map(d => `${d.operation} ${d.rename?.to ?? d.requirement!.name}`)
    expect(delta.requirements.map(r => `${r.operation.toUpperCase()} ${r.name}`).sort()).toEqual(expected.sort())
    for (const { requirement } of recorded) {
      if (!requirement) continue
      // The CLI leaves out examples without content. A reviewer should see them.
      const withContent = named(requirement.name).scenarios.filter(s => s.lines.length > 0)
      expect(withContent.map(s => s.name)).toEqual(requirement.scenarios.map(s => s.name))
    }
  })

  it('keeps positions that point into the file', () => expectConsistent(text, delta.requirements))

  it('does not read headings inside code as structure', () => {
    expect(delta.requirements.map(r => r.name)).not.toContain('Not real')
    expect(named('First').rule).toContain('### Requirement: Not real')
  })

  it('keeps labels, lists and code in the rule', () => {
    expect(named('First').rule).toContain('**Priority**: high')
    expect(named('First').rule).toContain('- bullet two')
  })

  it('reads plain keywords, wrapped lines and examples without steps', () => {
    const [bare, edge] = named('First').scenarios
    expect(bare.lines).toEqual([
      { keyword: 'given', text: 'a thing' },
      { keyword: 'when', text: 'it happens' },
      { keyword: 'and', text: 'also' },
      { keyword: 'then', text: 'good\nwith a continuation' },
    ])
    expect(edge.name).toBe('Edge case')
    expect(edge.lines[0]).toEqual({ keyword: null, text: 'Some prose only.' })
  })

  it('adds up repeated sections and marks empty examples', () => {
    expect(named('Second copy').operation).toBe('added')
    expect(named('Changes').scenarios.map(s => [s.name, s.lines.length])).toEqual([['S1', 2], ['Empty', 0]])
  })

  it('keeps why a requirement is removed, and removals written as a list', () => {
    expect(named('Gone').rule).toBe('**Reason**: Not needed.\n**Migration**: Use First.')
    expect(named('Bullet gone').operation).toBe('removed')
  })

  it('reads renames', () => {
    expect(named('New name')).toMatchObject({ operation: 'renamed', renamedFrom: 'Old name' })
  })

  it('reports a heading that OpenSpec does not read as a requirement', () => {
    expect(delta.problems).toHaveLength(1)
    expect(delta.problems[0].message).toContain('Notes heading')
    expect(splitLines(text)[delta.problems[0].line]).toBe('### Notes heading')
  })
})

describe('parseDeltaSpec', () => {
  it('shows a renamed and changed requirement once', () => {
    const { requirements } = parseDeltaSpec([
      '## RENAMED Requirements', '- FROM: `### Requirement: A`', '- TO: `### Requirement: B`',
      '## MODIFIED Requirements', '### Requirement: B', 'It SHALL work.',
    ].join('\n'))
    expect(requirements).toHaveLength(1)
    expect(requirements[0]).toMatchObject({ name: 'B', operation: 'modified', renamedFrom: 'A' })
  })

  it('reports requirements outside a delta section and renames without a partner', () => {
    const { requirements, problems } = parseDeltaSpec([
      '### Requirement: Early', 'x', '## Requirements', '### Requirement: Stray', 'x',
      '## RENAMED Requirements', '- FROM: `### Requirement: A`', '- FROM: `### Requirement: B`', '- TO: `### Requirement: C`',
      '- TO: `### Requirement: D`',
    ].join('\n'))
    expect(requirements.map(r => [r.renamedFrom, r.name])).toEqual([['B', 'C']])
    expect(problems.map(p => p.line)).toEqual([0, 3, 6, 9])
    expect(problems[1].message).toContain('under “Requirements”')
  })

  it.each([
    ['nothing', ''],
    ['a byte order mark and Windows line ends', '\uFEFF## ADDED Requirements\r\n\r\n### Requirement: A\r\nIt SHALL.\r\n\r\n#### Scenario: S\r\n- **WHEN** a\r\n- **THEN** b\r\n'],
    ['an unclosed code block', '## ADDED Requirements\n### Requirement: A\n```\n### Requirement: B\n#### Scenario: S'],
    ['a rule between dashes that is not frontmatter', '---\nJust text\n---\n## ADDED Requirements\n### Requirement: A\nIt SHALL.'],
    ['a heading without a body', '## ADDED Requirements\n### Requirement: A\n### Requirement: B'],
  ])('survives %s', (_, text) => {
    const { requirements } = parseDeltaSpec(text)
    expectConsistent(text, requirements)
    if (text) expect(requirements[0].name).toBe('A')
  })

  it('splits steps that share a line and accepts other bold styles', () => {
    const { requirements } = parseDeltaSpec([
      '## ADDED Requirements', '### Requirement: A', 'It SHALL.', '#### Scenario: S',
      '1. __Given:__ g', '2. **WHEN** a **THEN** b', '   - nested', '* **But**: c', '', 'When things settle, stop.',
    ].join('\n'))
    expect(requirements[0].scenarios[0].lines).toEqual([
      { keyword: 'given', text: 'g' },
      { keyword: 'when', text: 'a' },
      { keyword: 'then', text: 'b\n- nested' },
      { keyword: 'but', text: 'c' },
      { keyword: 'when', text: 'things settle, stop.' },
    ])
  })

  it('stays fast on a very large file', () => {
    const block = (i: number) => `### Requirement: Rule ${i}\nIt SHALL do ${i}.\n\n#### Scenario: S\n- **WHEN** a\n- **THEN** b\n`
    const text = `## ADDED Requirements\n${Array.from({ length: 5000 }, (_, i) => block(i)).join('\n')}`
    const started = performance.now()
    expect(parseDeltaSpec(text).requirements).toHaveLength(5000)
    expect(performance.now() - started).toBeLessThan(2000)
  })
})

describe('parseMainSpec', () => {
  it('reads title, purpose and which requirements the CLI can see', () => {
    const spec = parseMainSpec([
      '# Berths', '## Purpose', 'Who may moor where.', '', '---', '', '### Requirement: Lost', 'It SHALL.',
      '## Requirements', '### Requirement: Found', 'It SHALL.', '### Without a label', 'It SHALL.',
      '## Notes', '### Not one', 'text',
    ].join('\n'))
    expect(spec.title).toBe('Berths')
    expect(spec.requirements.map(r => [r.name, r.recognised])).toEqual([['Lost', false], ['Found', true], ['Without a label', true]])
  })
})
