import type { BeadLink, CityFormula, LoopRow, RunRow, SectionInfo, UsageWindow, WaitRow } from '../bindings'
import { hoursAgo } from './data'
import { fail, type CommandHandlers } from './ipc'

type CityWorkHandlers = Pick<CommandHandlers,
  | 'listOrderArguments' | 'listCityLoops' | 'listCityWaits' | 'listCityStranded' | 'listRunCosts'
  | 'listCityFormulas' | 'readCityFormulaSource' | 'saveCityFormula' | 'validateCityFormula' | 'deleteCityFormula' | 'previewCityFormula' | 'listCityFormulaRuns'>

const FIX_AND_REVIEW: CityFormula = {
  name: 'fix-and-review', description: 'Fix an issue and ask another agent to review it.', local: true,
  variables: [
    { name: 'reviewer', description: 'Agent to review the fix', required: false, default_value: 'reviewer', choices: [] },
    { name: 'branch', description: 'The fix is made on this branch', required: true, default_value: null, choices: [] },
  ],
}
const SOURCE = `formula = "fix-and-review"
description = "Fix an issue and ask another agent to review it."

[requires]
formula_compiler = ">=2.0.0"

[vars.reviewer]
description = "Agent to review the fix"
default = "reviewer"

[vars.branch]
description = "The fix is made on this branch"
required = true

[[steps]]
id = "fix"
title = "Fix it on {{branch}}"

[[steps]]
id = "review"
title = "Review by {{reviewer}}"
needs = ["fix"]
`

/** Loops, waits, formulas and costs of the invented city. */
export function createCityWork({ info, bead, isLive, runs, spent }: {
  info: (path: string) => SectionInfo
  bead: (id: string) => BeadLink
  isLive: () => boolean
  runs: () => RunRow[]
  spent: (share: number) => UsageWindow
}): CityWorkHandlers {
  const loop = (id: string, title: string, rest: Partial<LoopRow>): LoopRow => ({
    bead: { id, title, status: null, issue_type: 'convergence', rig: 'harbor', project_path: null }, state: 'active', iteration: '1/5', gate: 'manual',
    formula: 'fix-and-review', target: 'harbor/coder', rig: 'harbor', reason: null, updated_at: hoursAgo(1), retry_of: null, ...rest,
  })
  const loops = [
    loop('harbor-lp3', 'Shorten the confirmation email', { state: 'waiting_manual', iteration: '2/5' }),
    loop('harbor-lp2', 'Make the import faster', { gate: 'condition', iteration: '3/8' }),
    loop('harbor-lp1', 'Tidy the tide tables', { state: 'terminated', gate: 'condition', iteration: '5/5', reason: 'no_convergence' }),
  ]
  const waits: WaitRow[] = [
    { id: 'harbor-w1', session: 'harbor/coder-2', session_id: null, state: 'pending', issues: [bead('harbor-9k2.2')], any: false, note: 'Continue with the calendar when the search is done.', created_at: hoursAgo(3), expires_at: null },
  ]
  const sources = new Map([[FIX_AND_REVIEW.name, SOURCE]])
  const nameIn = (source: string) => /^formula\s*=\s*"([^"]+)"/m.exec(source)?.[1]
  const problems = (name: string, source: string) =>
    nameIn(source) !== name ? [`formula name "${nameIn(source) ?? ''}" does not match path name "${name}"`]
      : source.includes('[[steps]]') ? [] : ['formula has no steps']
  const known = (name: string): CityFormula =>
    name === FIX_AND_REVIEW.name ? FIX_AND_REVIEW : { name, description: /^description\s*=\s*"([^"]*)"/m.exec(sources.get(name) ?? '')?.[1] ?? null, variables: [], local: true }

  return {
    listOrderArguments: (_path, name) => name === 'nightly-tests'
      ? [{ name: 'suite', description: 'Which tests run', required: true }, { name: 'retries', description: null, required: false }]
      : [],
    listCityLoops: path => ({ info: info(path), loops: isLive() ? loops : [], total: isLive() ? loops.length : 0, truncated: false }),
    listCityWaits: path => ({ info: info(path), waits: isLive() ? waits : [], total: isLive() ? waits.length : 0, truncated: false }),
    listCityStranded: path => {
      const issues = isLive() ? [{ issue: bead('harbor-4fd'), convoy: bead('harbor-cv3') }] : []
      return { info: info(path), issues, total: issues.length, truncated: false }
    },
    listRunCosts: path => ({
      info: info(path),
      runs: [
        ...runs().map(run => ({ run_id: run.bead.id, usage: spent(0.05) })),
        { run_id: 'harbor-9k2.2', usage: spent(0.14) },
        { run_id: 'harbor-9k2.5', usage: spent(0.08) },
        { run_id: 'harbor-4fd', usage: spent(0.06) },
        { run_id: 'harbor-c0e', usage: spent(0.17) },
        { run_id: 'harbor-p5y', usage: spent(0.008) },
        { run_id: 'harbor-w8e', usage: spent(0.012) },
        { run_id: 'harbor-t3c', usage: spent(0.006) },
      ],
    }),
    listCityFormulas: path => {
      const formulas = [...sources.keys()].map(known)
      return { info: info(path), total: formulas.length, formulas }
    },
    readCityFormulaSource: (_path, name) => sources.get(name) ?? fail(`no editable city-local formula ${name}`),
    saveCityFormula: (_path, name, original, source) => {
      const [problem] = problems(name, source)
      if (problem) fail(problem)
      if ((sources.get(name) ?? null) !== original) fail(original === null ? `The city already has a formula named ${name}.` : 'The formula changed since you opened it.')
      sources.set(name, source)
      return null
    },
    validateCityFormula: (_path, name, source) => problems(name, source),
    deleteCityFormula: (_path, name) => { sources.delete(name); return null },
    previewCityFormula: (_path, _rig, _target, { name, vars }) => {
      const values: Partial<Record<string, string>> = { reviewer: 'reviewer', ...vars }
      if (name === FIX_AND_REVIEW.name && !values.branch) fail('variable "branch" is required')
      const titles = [...(sources.get(name) ?? '').matchAll(/^title\s*=\s*"([^"]*)"/gm)].map(match => match[1].replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? ''))
      return { is_old_format: false, description: known(name).description, steps: titles.map((title, i) => ({ id: `${name}.${i}`, title, kind: 'task', after: i > 0 ? [titles[i - 1]] : [] })) }
    },
    listCityFormulaRuns: (path, _rig, name) => {
      const found = runs().filter(run => run.formula === name)
      return { info: info(path), available: true, runs: found, total: found.length, truncated: false }
    },
  }
}
