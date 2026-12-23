import { describe, expect, it } from 'vitest'
import recorded from './fixtures/formula-list.json'
import { parseFormulaList } from './types'

const parse = (value: unknown, project = '/projects/harbor') => parseFormulaList(JSON.stringify(value), project)

// fixtures/formula-list.json is the output of `bd formula list --json` (bd 1.4.1), with other paths.
describe('parseFormulaList', () => {
  it('reads what bd prints', () => {
    const { formulas, parseError } = parse(recorded)
    expect(parseError).toBe(false)
    expect(formulas).toHaveLength(6)
    expect(formulas[2]).toEqual({
      name: 'release-checklist', description: 'Tag, build, publish and announce a release',
      type: 'workflow', steps: 4, vars: 1, location: 'project',
    })
    expect(formulas.filter(formula => formula.location === 'shared').map(formula => formula.name))
      .toEqual(['security-gate', 'weekly-triage'])
  })

  it('recognises the project folder on Windows, and only as a whole folder', () => {
    const item = (source: string) => [{ name: 'x', source }]
    expect(parse(item('C:\\work\\harbor\\.beads\\formulas\\x.formula.toml'), 'c:\\work\\harbor').formulas[0].location).toBe('project')
    expect(parse(item('/projects/harbor-old/.beads/formulas/x.formula.toml')).formulas[0].location).toBe('shared')
  })

  it('recognises the project folder over SSH', () => {
    const list = [{ name: 'x', source: '/srv/lighthouse/.beads/formulas/x.formula.toml' }]
    expect(parse(list, 'ssh://build-box/srv/lighthouse').formulas[0].location).toBe('project')
  })

  it.each(['\\\\wsl.localhost\\Ubuntu\\srv\\harbor', '\\\\wsl$\\Ubuntu\\srv\\harbor', '\\\\?\\UNC\\wsl.localhost\\Ubuntu\\srv\\harbor'])(
    'recognises the project folder inside WSL: %s', project => {
      const list = [{ name: 'x', source: '/srv/harbor/.beads/formulas/x.formula.toml' }]
      expect(parse(list, project).formulas[0].location).toBe('project')
    })

  it('accepts entries without details', () => {
    expect(parse([{ name: 'x' }, { description: 'no name' }, 'x']).formulas)
      .toEqual([{ name: 'x', description: '', type: null, steps: 0, vars: 0, location: null }])
  })

  it('tells an empty list from output it cannot read', () => {
    expect(parseFormulaList('', '/p')).toEqual({ formulas: [], parseError: false })
    expect(parse(null)).toEqual({ formulas: [], parseError: false })
    expect(parse({ formulas: [] }).parseError).toBe(true)
    expect(parseFormulaList('Error: x', '/p').parseError).toBe(true)
  })
})
