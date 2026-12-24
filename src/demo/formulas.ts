import type { FormulaValue, FormulaVariable } from '../bindings'
import { fail, type CommandHandlers } from './ipc'
import type { DemoProject } from './project'
import { runIssues, type RunStep } from './workflows'

type Values = Record<string, string>
interface DemoFormula {
  description: string
  temporary?: boolean
  variables: FormulaVariable[]
  steps: (values: Values) => RunStep[]
}

const variable = (name: string, description: string, facts: Partial<FormulaVariable> = {}): FormulaVariable => ({
  name, description, default: null, choices: [], pattern: null, kind: 'text', required: facts.default === undefined, declared: true, ...facts,
})

const chain = (...titles: string[]): RunStep[] =>
  titles.map((title, index) => ({ key: `s${index + 1}`, title, ...(index > 0 && { needs: [`s${index}`] }) }))

const DEMO_FORMULAS: Record<string, DemoFormula> = {
  'berth-inspection': {
    description: 'Inspect a berth, file defects and plan the repairs',
    variables: [
      variable('berth', 'Letter of the pier and number of the berth, such as A7', { pattern: '^[A-Z][0-9]+$' }),
      variable('days', 'Days until the report is due', { default: '14', kind: 'number' }),
      variable('diver', 'Whether a diver checks the piles under water', { default: 'false', kind: 'yes_no' }),
      variable('season', 'Season of the inspection', { default: 'spring', choices: ['spring', 'summer', 'autumn'] }),
    ],
    steps: ({ berth, days, diver, season }) => [
      { key: 'inspect', title: `Inspect berth ${berth} in ${season}` },
      ...(diver === 'true' ? [{ key: 'dive', title: `Send a diver to berth ${berth}`, needs: ['inspect'] }] : []),
      { key: 'defects', title: 'File the defects', type: 'epic', needs: ['inspect'] },
      { key: 'photo', title: 'Photograph each defect', parent: 'defects' },
      { key: 'report', title: `Write the report within ${days} days`, needs: ['photo'], parent: 'defects' },
      { key: 'approve', title: 'Approve the repairs', needs: ['defects', 'gate'] },
      { key: 'gate', title: 'Gate: human', type: 'gate' },
    ],
  },
  'incident-review': {
    description: 'Timeline, causes and follow-up issues',
    variables: [],
    steps: () => chain('Write down the timeline', 'Find the causes', 'File the follow-up issues'),
  },
  'release-checklist': {
    description: 'Tag, build, publish and announce a release',
    variables: [variable('version', 'Version without a "v", such as 2.4.0', { pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$' })],
    steps: ({ version }) => chain(`Tag version ${version}`, 'Build the installers', `Publish ${version}`, 'Announce the release'),
  },
  'season-opening': {
    description: 'Prepare every pier for the start of the season',
    temporary: true,
    variables: [variable('opens', 'Day on which the harbour opens'), variable('pier', 'Pier to start with', { default: 'A' })],
    steps: ({ opens, pier }) => chain(
      `Check the lamps of pier ${pier}`, `Check the power of pier ${pier}`, 'Put out the buoys', 'Update the berth plan', 'Brief the harbour office', `Open on ${opens}`,
    ),
  },
  'weekly-triage': {
    description: 'Sort, label and assign the new issues of a week',
    variables: [variable('team', 'Who takes part', { default: 'everyone' }), variable('week', 'Number of the week', { kind: 'number' })],
    steps: ({ team, week }) => chain(`Triage the issues of week ${week} with ${team}`),
  },
}

/** Mirrors src-tauri/src/commands/formulas.rs. */
export function createFormulaHandlers(project: DemoProject): Pick<CommandHandlers, 'readFormula' | 'previewFormula' | 'startFormula'> {
  let started = 0
  const get = (name: string) => DEMO_FORMULAS[name] ?? fail(`${name} not found as formula or proto ID`)

  /** Checks the values like bd. */
  const steps = (name: string, given: FormulaValue[]): RunStep[] => {
    const formula = get(name)
    const typed = Object.fromEntries(given.filter(({ value }) => value.trim() !== '').map(({ name: key, value }) => [key, value]))
    const missing = formula.variables.filter(({ name: key, required }) => required && !typed[key]).map(({ name: key }) => key)
    if (missing.length > 0) return fail(`missing required variables: ${missing.join(', ')}`)
    for (const { name: key, pattern } of formula.variables) {
      if (pattern && typed[key] && !new RegExp(pattern).test(typed[key])) {
        return fail(`formula "${name}": variable validation failed:\n  - variable "${key}": value "${typed[key]}" does not match pattern "${pattern}"`)
      }
    }
    return formula.steps({ ...Object.fromEntries(formula.variables.map(({ name: key, default: value }) => [key, value ?? ''])), ...typed })
  }

  return {
    readFormula: (_path, name) => {
      const { description, temporary = false, variables } = get(name)
      return { description, temporary, variables }
    },
    previewFormula: (_path, name, values) => ({
      issues: [{ title: name, depth: 0 }, ...steps(name, values).map(({ title, parent }) => ({ title, depth: parent ? 2 : 1 }))],
      output: null,
    }),
    startFormula: (_path, name, values, labels) => {
      const id = `harbor-run${++started}`
      const issues = runIssues(id, name, get(name).description, steps(name, values), new Date().toISOString())
      project.addAll(issues.map(issue => ({ ...issue, labels: [...labels] })))
      return { id, issues: issues.length, label_problem: null }
    },
  }
}
