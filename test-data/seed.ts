// Reads and extends the sample project in test-data/harbor. Shared by the browser demo
// (Vite) and scripts/ (Node), so it only works on values: no file access, no imports.

/** One line of issues.jsonl, in the format of `bd import`. */
export interface SeedIssue {
  id: string
  title: string
  description?: string
  design?: string
  acceptance_criteria?: string
  notes?: string
  due_at?: string
  estimated_minutes?: number
  external_ref?: string
  issue_type: string
  status: string
  priority: number
  assignee?: string
  created_by: string
  created_at: string
  updated_at: string
  closed_at?: string
  labels: string[]
  dependencies?: Array<{ issue_id: string; depends_on_id: string; type: string }>
  comments?: Array<{ issue_id: string; author: string; text: string; created_at: string }>
}

/** Content of project.json. */
export interface SeedProject {
  name: string
  prefix: string
  branch: string
  /** "Now" in issues.jsonl and changeTimes. Move every time by the distance to the real now. */
  referenceTime: string
  author: { name: string; email: string }
  /** Last modified time of each folder in openspec/changes and openspec/changes/archive. */
  changeTimes: Record<string, string>
}

const HOUR = 3_600_000
const isoTime = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')

/** Moves a time of the sample project so that its reference time becomes `now`. */
export function shiftTime(time: string, project: SeedProject, now: number): string {
  return isoTime(Date.parse(time) + now - Date.parse(project.referenceTime))
}

/** A due date is a day, which Beads stores as its first moment on this computer. */
function startOfDay(time: string): string {
  const date = new Date(time)
  return isoTime(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime())
}

export function contextLabels({ name, branch }: SeedProject): string[] {
  return [`branch:${branch}`, `repo:${name}`, `worktree:${name}`]
}

/** Issues of issues.jsonl plus `extra` generated ones, with their times moved to `now`. */
export function loadIssues(
  jsonl: string, project: SeedProject, { now, extra = 0, changes = 0 }: { now: number; extra?: number; changes?: number },
): SeedIssue[] {
  const issues: SeedIssue[] = jsonl.split('\n').filter(line => line.trim()).map(line => JSON.parse(line))
  for (let i = 0; i < extra; i++) issues.push(generateIssue(i, changes, project))
  const shift = (time: string) => shiftTime(time, project, now)
  return issues.map(issue => ({
    ...issue,
    created_at: shift(issue.created_at),
    updated_at: shift(issue.updated_at),
    ...(issue.due_at && { due_at: startOfDay(shift(issue.due_at)) }),
    ...(issue.closed_at && { closed_at: shift(issue.closed_at) }),
    ...(issue.comments && { comments: issue.comments.map(c => ({ ...c, created_at: shift(c.created_at) })) }),
  }))
}

/** Extra issue for large projects, spread over the generated changes if there are any. */
function generateIssue(i: number, changes: number, project: SeedProject): SeedIssue {
  const topic = ['Tidy logging', 'Extend coverage', 'Review copy', 'Check limits'][i % 4]
  const area = ['api', 'web', 'database'][i % 3]
  const status = ['open', 'open', 'in_progress', 'closed', 'closed'][i % 5]
  const hoursBefore = (hours: number) => isoTime(Date.parse(project.referenceTime) - hours * HOUR)
  return {
    id: `${project.prefix}-x${i.toString(36)}`,
    title: `${topic} in the ${area} module, part ${i + 1}`,
    issue_type: 'task',
    status,
    priority: i % 5,
    created_by: project.author.name,
    created_at: hoursBefore(600 + i),
    updated_at: hoursBefore(1 + i),
    ...(status === 'closed' && { closed_at: hoursBefore(1 + i) }),
    labels: [
      ...contextLabels(project), `area:${area}`,
      ...(changes > 0 ? [`openspec:${changeName(i % changes)}`] : []),
    ].sort(),
  }
}

const changeName = (i: number) => `module-cleanup-${i + 1}`

/** Extra OpenSpec change for large projects: its files, relative to the change folder. */
export function generateChange(i: number, project: SeedProject) {
  const capability = `module-${(i % 12) + 1}`
  const done = i % 9
  const tasks = Array.from({ length: 8 }, (_, task) => `- [${task < done ? 'x' : ' '}] 1.${task + 1} Tidy part ${task + 1}`)
  return {
    name: changeName(i),
    modified: isoTime(Date.parse(project.referenceTime) - (210 + i) * HOUR),
    files: {
      '.openspec.yaml': 'schema: spec-driven\ncreated: 2025-12-01\n',
      'proposal.md': `## Why\n\nPart ${i + 1} of the module cleanup.\n\n## What Changes\n\n- Tidy ${capability}\n`,
      'design.md': '## Context\n\nThe module grew over several years.\n',
      'tasks.md': `## 1. Cleanup\n\n${tasks.join('\n')}\n`,
      [`specs/${capability}/spec.md`]:
        `## ADDED Requirements\n\n### Requirement: Cleanup step ${i + 1}\n\nThe module SHALL log each failure once.\n\n` +
        '#### Scenario: Failure\n\n- **WHEN** a request fails\n- **THEN** the log contains one entry\n',
    } as Record<string, string>,
  }
}
