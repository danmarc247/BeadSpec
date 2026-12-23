import type { UpstreamTracker } from '../stores/moduleSettings'

export const TASK_SOURCES: ReadonlyArray<{ value: UpstreamTracker; label: string; hint?: string }> = [
  { value: 'none', label: 'None', hint: 'Always works' },
  { value: 'linear', label: 'Linear' },
  { value: 'jira', label: 'Jira' },
  { value: 'github', label: 'GitHub Issues' },
  { value: 'gitlab', label: 'GitLab Issues' },
]

const nameOf = (source: UpstreamTracker) => TASK_SOURCES.find(({ value }) => value === source)?.label ?? source

/** What a choice means today, without a promise that is not kept yet. */
export function taskSourceNote(source: UpstreamTracker): string {
  return source === 'none'
    ? 'Tasks come from the project itself. Nothing to set up.'
    : `BeadSpec does not sync with ${nameOf(source)} yet. Your choice is saved for when it does; until then tasks come from the project itself.`
}
