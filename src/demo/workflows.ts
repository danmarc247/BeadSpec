import { hoursAgo } from './data'
import type { DemoTask } from './project'

/** One issue that a workflow run creates. `needs` and `parent` name other keys of the run. */
export interface RunStep {
  key: string
  title: string
  type?: string
  needs?: string[]
  parent?: string
}

const BERTHS = ['A7', 'B2', 'C4', 'A1', 'D9']
/** How far the first run is: finished, being worked on, or stuck with a question. */
const STATUS: Record<string, string> = { inspect: 'closed', photo: 'closed', dive: 'in_progress', costs: 'blocked' }
const LABELS = ['branch:main', 'repo:harbor', 'worktree:harbor']

const inspection = (berth: string): RunStep[] => [
  { key: 'inspect', title: `Inspect berth ${berth}` },
  { key: 'dive', title: `Check the piles of berth ${berth} under water`, needs: ['inspect'] },
  { key: 'defects', title: `File the defects of berth ${berth}`, type: 'epic', needs: ['inspect'] },
  { key: 'photo', title: 'Photograph each defect', parent: 'defects' },
  { key: 'report', title: 'Write the defect report', needs: ['photo'], parent: 'defects' },
  { key: 'costs', title: 'Estimate the cost of the repairs', needs: ['report'] },
  { key: 'gate', title: 'Gate: human', type: 'gate' },
  { key: 'approve', title: `Approve the repairs of berth ${berth}`, needs: ['costs', 'gate'] },
]

/** The issues of one run, linked like those of `bd mol pour`. The first one is the run itself. */
export function runIssues(id: string, title: string, description: string, steps: RunStep[], created_at: string): DemoTask[] {
  const idOf = (key: string) => `${id}-${key}`
  const issue = (patch: Partial<DemoTask> & Pick<DemoTask, 'id' | 'title'>): DemoTask => ({
    status: 'open', priority: 2, task_type: 'task', assignee: null, description: null, design: null, acceptance_criteria: null, notes: null,
    due_at: null, defer_until: null, estimated_minutes: null, external_ref: null, labels: [], dependencies: [], dependents: [], links: [],
    created_at, updated_at: created_at, worker: null, parent: id, run: id, ...patch,
  })
  return [
    issue({ id, title, description, task_type: 'molecule', parent: null }),
    ...steps.map(({ key, title: stepTitle, type, needs = [], parent }) => issue({
      id: idOf(key), title: stepTitle, task_type: type ?? 'task', dependencies: needs.map(idOf), parent: parent ? idOf(parent) : id,
    })),
  ]
}

/** Generated runs for the `runs` option of the demo. The first one is under way. */
export function sampleRuns(count: number): DemoTask[] {
  return Array.from({ length: count }, (_, index) => {
    const berth = BERTHS[index % BERTHS.length]
    const id = `harbor-mol-${(index + 1).toString(36)}`
    return runIssues(id, `Inspection of berth ${berth}`, 'Inspect a berth, file defects and plan the repairs', inspection(berth), hoursAgo(20 + index))
      .map(task => ({ ...task, labels: LABELS, status: index === 0 ? STATUS[task.id.slice(id.length + 1)] ?? 'open' : 'open' }))
  }).flat()
}
