import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { NewIssue } from '../bindings'
import { draftStorage } from '../lib/draftStorage'
import { DEFAULT_PRIORITY } from '../lib/priority'

export interface ParentRef {
  id: string
  title: string
}

/** A new issue as it is being written. */
export interface IssueDraft {
  title: string
  description: string
  issueType: string
  priority: number
  assignee: string
  labels: string[]
  parent: ParentRef | null
  /** Slug of the OpenSpec change it belongs to. */
  change: string | null
  /** Labels of the workspace the user took out. */
  withoutLabels: string[]
}

export const EMPTY_DRAFT: IssueDraft = {
  title: '', description: '', issueType: 'task', priority: DEFAULT_PRIORITY, assignee: '', labels: [], parent: null, change: null, withoutLabels: [],
}

/** Beads refuses longer ones. */
export const MAX_TITLE = 500

export const ISSUE_TYPES = [
  { value: 'task', label: 'Task' },
  { value: 'bug', label: 'Bug' },
  { value: 'feature', label: 'Feature' },
  { value: 'epic', label: 'Epic' },
  { value: 'chore', label: 'Chore' },
  { value: 'decision', label: 'Decision' },
] as const

/** What is wrong with the title, or null. */
export function titleProblem(title: string): string | null {
  const length = [...title.trim()].length
  if (length === 0) return 'Enter a title'
  return length > MAX_TITLE ? `The title is ${length - MAX_TITLE} characters too long` : null
}

export function toNewIssue(draft: IssueDraft): NewIssue {
  const labels = draft.change ? [...draft.labels, `openspec:${draft.change}`] : draft.labels
  return {
    title: draft.title.trim(),
    description: draft.description.trim() ? draft.description : null,
    issue_type: draft.issueType,
    priority: draft.priority,
    assignee: draft.assignee.trim() || null,
    labels: [...new Set(labels)],
    parent: draft.parent?.id ?? null,
  }
}

interface NewIssueState {
  /** The project the open form is for. Fixed when it opens. */
  openFor: string | null
  /** One draft per project. It outlives a closed form, a failed save and a restart. */
  drafts: Record<string, IssueDraft>
}

export const useNewIssue = create<NewIssueState>()(persist(
  (): NewIssueState => ({ openFor: null, drafts: {} }),
  { name: 'beadspec-new-issue-drafts', storage: draftStorage(), partialize: ({ drafts }) => ({ drafts }) },
))

export function openNewIssue(project: string | null, parent?: ParentRef) {
  if (!project) return
  if (parent) editNewIssue(project, { parent: { id: parent.id, title: parent.title } })
  useNewIssue.setState({ openFor: project })
}

export const closeNewIssue = () => useNewIssue.setState({ openFor: null })

export function editNewIssue(project: string, patch: Partial<IssueDraft>) {
  useNewIssue.setState(({ drafts }) => ({ drafts: { ...drafts, [project]: { ...EMPTY_DRAFT, ...drafts[project], ...patch } } }))
}

export function discardNewIssue(project: string) {
  useNewIssue.setState(({ drafts: { [project]: _discarded, ...others } }) => ({ drafts: others }))
}
