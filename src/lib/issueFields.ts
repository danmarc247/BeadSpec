import type { IssueField, TaskDetail } from '../bindings'

export type { IssueField }

/** Fields with a longer text in markdown, each with a section of its own. */
export const TEXT_FIELDS = ['description', 'acceptance_criteria', 'design', 'notes'] as const
export type TextField = (typeof TEXT_FIELDS)[number]

export const FIELD_LABELS: Record<IssueField, string> = {
  title: 'Title',
  description: 'Description',
  acceptance_criteria: 'Acceptance criteria',
  design: 'Design',
  notes: 'Notes',
  due: 'Due date',
  estimate: 'Estimate',
  external_ref: 'Reference',
  parent: 'Part of',
}

/** What a field holds, as Beads stores it. An empty text is an empty field. */
export function storedValue(task: Partial<TaskDetail>, field: IssueField): string {
  switch (field) {
    case 'due': return task.due_at ?? ''
    case 'estimate': return task.estimated_minutes ? String(task.estimated_minutes) : ''
    default: return task[field] ?? ''
  }
}

/** The part of an issue that shows a stored value. */
export function patchOf(field: IssueField, value: string | null): Partial<TaskDetail> {
  switch (field) {
    case 'due': return { due_at: value }
    case 'estimate': return { estimated_minutes: value ? Number(value) : null }
    case 'title': return { title: value ?? '' }
    default: return { [field]: value }
  }
}

/** "1h 30m". Days are left out, because a working day has no fixed length. */
export function formatEstimate(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  return [hours > 0 && `${hours}h`, minutes % 60 > 0 && `${minutes % 60}m`].filter(Boolean).join(' ') || '0m'
}

/** Minutes in "90", "90m", "1.5h", "1h 30m" or "1:30", or null when it is none of these. */
export function parseEstimate(text: string): number | null {
  const typed = text.trim().toLowerCase().replace(',', '.')
  const clock = /^(\d+):([0-5]\d)$/.exec(typed)
  if (clock) return Number(clock[1]) * 60 + Number(clock[2])
  if (/^\d+$/.test(typed)) return Number(typed)
  const parts = /^(?:(\d+(?:\.\d+)?)\s*(?:h|hours?))?\s*(?:(\d+)\s*(?:m|min|minutes?))?$/.exec(typed)
  if (!parts || (parts[1] === undefined && parts[2] === undefined)) return null
  return Math.round(Number(parts[1] ?? 0) * 60) + Number(parts[2] ?? 0)
}

/** A stored value as it is typed. */
export const typedValue = (field: IssueField, value: string): string =>
  (field === 'estimate' && value ? formatEstimate(Number(value)) : value)

const MAX_MINUTES = 2 ** 31 - 1

/** What to store for a typed text: null empties the field. */
export function parseField(field: IssueField, text: string): { value: string | null } | { error: string } {
  if (field === 'title') return text.trim() ? { value: text.trim() } : { error: 'Enter a title' }
  if (field === 'external_ref') return { value: text.trim() || null }
  if (field === 'estimate' && text.trim()) {
    const minutes = parseEstimate(text)
    if (minutes === null || minutes > MAX_MINUTES) return { error: 'Enter hours and minutes, such as 1h 30m' }
    return { value: minutes > 0 ? String(minutes) : null }
  }
  return { value: text || null }
}

/** A web address, for a reference that can be opened. Only http and https. */
export function webAddress(reference: string): string | null {
  try {
    const { protocol, href } = new URL(reference)
    return protocol === 'https:' || protocol === 'http:' ? href : null
  } catch {
    return null
  }
}
