import { describe, expect, it } from 'vitest'
import {
  HIDDEN_WORKFLOW_FORMULAS,
  WORKFLOW_PACKS,
  defaultWorkflowSettings,
  evaluateProjectSetup,
  isHiddenWorkflowFormula,
  resolveWorkflowFormula,
  validateWorkflowSettings,
  visibleExtraFormulas,
} from './catalogue'

describe('workflow catalogue', () => {
  it('includes Superpowers, Compound Engineering, gstack, BMAD, PR Pipeline, and Gas City Base', () => {
    const ids = WORKFLOW_PACKS.map(pack => pack.id)
    expect(ids).toEqual([
      'superpowers',
      'compound-engineering',
      'gstack',
      'bmad',
      'pr-pipeline',
      'gascity',
    ])
  })

  it('hides the two unsafe pr-pipeline formulas', () => {
    expect(isHiddenWorkflowFormula('mol-pr-triage')).toBe(true)
    expect(isHiddenWorkflowFormula('mol-pr-from-issue')).toBe(true)
    expect(isHiddenWorkflowFormula('mol-pr-start')).toBe(false)
    expect([...HIDDEN_WORKFLOW_FORMULAS].sort()).toEqual(['mol-pr-from-issue', 'mol-pr-triage'])

    const prPack = WORKFLOW_PACKS.find(pack => pack.id === 'pr-pipeline')!
    const visibleNames = visibleExtraFormulas(prPack).map(option => option.name)
    expect(visibleNames).toEqual(['mol-pr-start', 'mol-pr-blast-radius', 'mol-pr-review', 'mol-pr-ship'])
    expect(visibleNames).not.toContain('mol-pr-triage')
    expect(visibleNames).not.toContain('mol-pr-from-issue')
  })

  it('resolves per-scope formulas and ignores hidden formula overrides', () => {
    const superpowers = WORKFLOW_PACKS.find(pack => pack.id === 'superpowers')!
    expect(resolveWorkflowFormula(superpowers, 'issue')).toBe('superpowers-development')
    expect(resolveWorkflowFormula(superpowers, 'change')).toBe('superpowers-implementation')
    expect(resolveWorkflowFormula(superpowers, 'scratch')).toBe('superpowers-build')

    const prPack = WORKFLOW_PACKS.find(pack => pack.id === 'pr-pipeline')!
    expect(resolveWorkflowFormula(prPack, 'issue', 'mol-pr-from-issue')).toBe('mol-pr-start')
    expect(resolveWorkflowFormula(prPack, 'issue', 'mol-pr-ship')).toBe('mol-pr-ship')
  })

  it('validates workflow settings locally so invalid values cannot reach gc', () => {
    const superpowers = WORKFLOW_PACKS.find(pack => pack.id === 'superpowers')!
    const valid = defaultWorkflowSettings(superpowers)
    expect(validateWorkflowSettings(superpowers, 'scratch', valid)).toEqual([])

    const bad = {
      ...valid,
      artifactRoot: '../escape',
      drainPolicy: 'banana' as typeof valid.drainPolicy,
      interactionMode: 'banana' as typeof valid.interactionMode,
    }
    const errors = validateWorkflowSettings(superpowers, 'scratch', bad)
    expect(errors).toHaveLength(3)
  })

  it('reports missing project check files for method packs and passes once both are present', () => {
    const bmad = WORKFLOW_PACKS.find(pack => pack.id === 'bmad')!
    const empty = evaluateProjectSetup(bmad, new Set())
    expect(empty.ready).toBe(false)
    expect(empty.missing.map(item => item.path)).toEqual(['.gc/scripts/checks/', 'schemas/build'])

    const partial = evaluateProjectSetup(bmad, new Set(['.gc/scripts/checks/']))
    expect(partial.ready).toBe(false)
    expect(partial.missing.map(item => item.path)).toEqual(['schemas/build'])

    const ready = evaluateProjectSetup(bmad, new Set(['.gc/scripts/checks/', 'schemas/build']))
    expect(ready.ready).toBe(true)
    expect(ready.missing).toEqual([])

    const gascity = WORKFLOW_PACKS.find(pack => pack.id === 'gascity')!
    expect(evaluateProjectSetup(gascity, new Set()).ready).toBe(true)
  })
})
