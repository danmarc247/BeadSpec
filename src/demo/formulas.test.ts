import { describe, expect, it } from 'vitest'
import { FORMULAS } from './data'
import { createFormulaHandlers } from './formulas'
import { parseOptions } from './options'
import { DemoProject } from './project'

const PATH = '/home/dev/harbor'
const setUp = () => {
  const project = new DemoProject(parseOptions(new URLSearchParams()))
  return { project, handlers: createFormulaHandlers(project) }
}

describe('the formulas of the demo', () => {
  it('starts every formula that the list offers to start, with the steps and values it lists', async () => {
    const { handlers } = setUp()
    for (const { name, type, steps, vars } of FORMULAS) {
      if (type === 'aspect' || type === 'expansion') continue
      const { variables } = await handlers.readFormula(PATH, name)
      expect(variables.filter(variable => variable.declared), name).toHaveLength(vars)
      const values = variables.map(variable => ({ name: variable.name, value: variable.default ?? (variable.name === 'version' ? '2.4.0' : 'A7') }))
      const { issues } = await handlers.previewFormula(PATH, name, values)
      expect(issues.length, name).toBeGreaterThan(steps)
    }
  })

  it('refuses values like bd', async () => {
    const { handlers } = setUp()
    const preview = async (berth: string) => handlers.previewFormula(PATH, 'berth-inspection', [{ name: 'berth', value: berth }])
    await expect(preview('')).rejects.toBe('missing required variables: berth')
    await expect(preview('x')).rejects.toContain('does not match pattern')
  })

  it('creates what the preview showed, with the labels', async () => {
    const { handlers, project } = setUp()
    const values = [{ name: 'berth', value: 'C4' }, { name: 'diver', value: 'true' }]
    const { issues } = await handlers.previewFormula(PATH, 'berth-inspection', values)
    const started = await handlers.startFormula(PATH, 'berth-inspection', values, ['branch:main'])
    const run = [...project.tasks.values()].filter(task => task.run === started.id)
    expect(run.map(task => task.title)).toEqual(issues.map(issue => issue.title))
    expect(started.issues).toBe(run.length)
    expect(run.every(task => task.labels.includes('branch:main'))).toBe(true)
    // Links go both ways, as for the other issues.
    const inspect = run.find(task => task.title === 'Inspect berth C4 in spring')!
    expect(inspect.dependents.length).toBeGreaterThan(0)
  })
})
