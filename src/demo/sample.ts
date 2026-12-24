import harborIssuesJsonl from '../../test-data/harbor/issues.jsonl?raw'
import harborProject from '../../test-data/harbor/project.json'
import zipboxIssuesJsonl from '../../test-data/zipbox/issues.jsonl?raw'
import zipboxProject from '../../test-data/zipbox/project.json'
import { generateChange, loadIssues, shiftTime, type SeedIssue, type SeedProject } from '../../test-data/seed'
import type { ChangeInfo, HistoryEntry } from '../bindings'
import type { SampleProjectId } from '../lib/learn/sample'
import { NOW } from './data'
import type { DemoTask } from './project'

// The sample projects in test-data/, in the shapes the backend returns.

const HARBOR_CHANGES_DIR = '../../test-data/harbor/files/openspec/changes/'
const harborOpenspecFiles: Record<string, string> = import.meta.glob(
  '../../test-data/harbor/files/openspec/changes/**/*.md', { query: '?raw', import: 'default', eager: true },
)
const ZIPBOX_CHANGES_DIR = '../../test-data/zipbox/files/openspec/changes/'
const zipboxOpenspecFiles: Record<string, string> = import.meta.glob(
  '../../test-data/zipbox/files/openspec/changes/**/*.md', { query: '?raw', import: 'default', eager: true },
)

interface SampleSource {
  issuesJsonl: string
  project: SeedProject & { changeTimes: Record<string, string> }
  changesDir: string
  openspecFiles: Record<string, string>
}

const SAMPLES: Record<SampleProjectId, SampleSource> = {
  harbor: { issuesJsonl: harborIssuesJsonl, project: harborProject, changesDir: HARBOR_CHANGES_DIR, openspecFiles: harborOpenspecFiles },
  zipbox: { issuesJsonl: zipboxIssuesJsonl, project: zipboxProject, changesDir: ZIPBOX_CHANGES_DIR, openspecFiles: zipboxOpenspecFiles },
}

const WORKER_NOTE = /^Auto-filed by ruflo-([\w-]+) worker/

function toDemoTask(issue: SeedIssue): DemoTask & { comments: HistoryEntry[] } {
  return {
    id: issue.id,
    title: issue.title,
    status: issue.status,
    priority: issue.priority,
    task_type: issue.issue_type,
    assignee: issue.assignee ?? null,
    description: issue.description ?? null,
    design: issue.design ?? null,
    acceptance_criteria: issue.acceptance_criteria ?? null,
    // The note of a worker is shown as where the issue comes from.
    notes: WORKER_NOTE.test(issue.notes ?? '') ? null : issue.notes ?? null,
    due_at: issue.due_at ?? null,
    defer_until: null,
    estimated_minutes: issue.estimated_minutes ?? null,
    external_ref: issue.external_ref ?? null,
    labels: issue.labels,
    dependencies: (issue.dependencies ?? []).filter(edge => edge.type === 'blocks').map(edge => edge.depends_on_id),
    dependents: [],
    links: (issue.dependencies ?? []).filter(edge => edge.type !== 'blocks' && edge.type !== 'parent-child')
      .map(edge => ({ id: edge.depends_on_id, kind: edge.type, outgoing: true })),
    parent: issue.dependencies?.find(edge => edge.type === 'parent-child')?.depends_on_id ?? null,
    run: null,
    created_at: issue.created_at,
    updated_at: issue.updated_at,
    worker: WORKER_NOTE.exec(issue.notes ?? '')?.[1] ?? null,
    comments: (issue.comments ?? []).map((comment, i) => ({
      id: `${issue.id}-c${i + 1}`, field: 'comment', old_value: null, new_value: null, actor: comment.author,
      timestamp: comment.created_at, entry_type: 'comment', body: comment.text,
    })),
  }
}

/** The sample issues, and `extra` generated ones spread over `changes` generated changes. */
export const loadTasks = (extra: number, changes: number, sample: SampleProjectId = 'harbor') => {
  const source = SAMPLES[sample]
  return loadIssues(source.issuesJsonl, source.project, { now: NOW, extra, changes }).map(toDemoTask)
}

interface SampleChange {
  info: ChangeInfo
  /** Text by path inside the change folder. */
  files: Record<string, string>
}

function toChange(folder: string, modified: string, files: Record<string, string>, project: SeedProject): SampleChange {
  const is_archived = folder.startsWith('archive/')
  const name = folder.replace('archive/', '')
  return {
    files,
    info: {
      name,
      // Archived changes carry a date that is not part of the slug.
      slug: is_archived ? name.replace(/^\d{4}-\d\d-\d\d-/, '') : name,
      is_archived,
      has_proposal: 'proposal.md' in files,
      has_design: 'design.md' in files,
      has_tasks: 'tasks.md' in files,
      task_files: 'tasks.md' in files ? ['tasks.md'] : [],
      last_modified: String(Math.floor(Date.parse(shiftTime(modified, project, NOW)) / 1000)),
      specs: Object.keys(files).flatMap(path => /^specs\/(.+)\/spec\.md$/.exec(path)?.[1] ?? []).sort(),
    },
  }
}

/** The sample changes, and `extra` generated ones. */
export function loadChanges(extra: number, sample: SampleProjectId = 'harbor'): SampleChange[] {
  const source = SAMPLES[sample]
  const folders = new Map<string, Record<string, string>>()
  for (const [path, text] of Object.entries(source.openspecFiles)) {
    const [, folder, file] = /^((?:archive\/)?[^/]+)\/(.+)$/.exec(path.slice(source.changesDir.length))!
    folders.set(folder, { ...folders.get(folder), [file]: text })
  }
  const times: Record<string, string> = source.project.changeTimes
  const sampleChanges = [...folders].map(([folder, files]) => toChange(folder, times[folder.replace('archive/', '')], files, source.project))
  const generated = Array.from({ length: extra }, (_, i) => {
    const { name, modified, files } = generateChange(i, source.project)
    return toChange(name, modified, files, source.project)
  })
  return [...sampleChanges, ...generated].sort((a, b) =>
    Number(a.info.is_archived) - Number(b.info.is_archived) || (a.info.name < b.info.name ? -1 : 1))
}
