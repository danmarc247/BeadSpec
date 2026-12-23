/**
 * Plain-language manager vocabulary for the Progress Dashboard.
 *
 * Lead decisions (binding):
 * - Managers read "closed" for a finished plan, never "archived" (first mention in
 *   the glossary notes "(OpenSpec calls this archived)").
 * - Never say a plan is "agreed" or "approved".
 * - "Waiting for its turn" and "Stuck" are always kept distinct.
 */

export const WORDS = {
  plan: 'Plan',
  plans: 'Plans',
  requirements: 'Requirements',
  item: 'Item',
  items: 'Items',
  group: 'Group of work',
  groups: 'Groups of work',
  checklist: 'Checklist',
  ready: 'Can start',
  active: 'In progress',
  waiting: 'Waiting for its turn',
  stuck: 'Stuck',
  postponed: 'Postponed',
  closed: 'Closed',
  decision: 'Needs a decision',
} as const

export interface GlossaryEntry {
  term: string
  explanation: string
}

export const COUNTING_RULES: readonly string[] = [
  'Counts items, not hours or effort. Percentages are always rounded down; 100% appears only when nothing is left.',
  'Groups of work are counted by the items inside them, so nothing is counted twice.',
  'When a plan has both a checklist and tracked items and they differ, the lower figure counts.',
  'Postponed items stay in the total as not done.',
  'Dropped items (replaced, duplicate, dismissed questions, or not planned) are left out of both numbers.',
  'When a plan is closed (OpenSpec calls this archived), it leaves the overall percentage and moves to Closed in the period.',
]

export const GLOSSARY: readonly GlossaryEntry[] = [
  { term: 'Plan', explanation: 'A piece of work written down before building it: why, what, and a checklist.' },
  { term: 'Requirements', explanation: 'What the product must do. Each plan adds or changes some.' },
  { term: 'Item', explanation: 'One piece of work the team tracks, such as a task, a bug, or a question.' },
  { term: 'Group of work', explanation: 'An item that only holds other items. We count what is inside, not the group.' },
  { term: 'Checklist', explanation: 'The list of steps inside a plan.' },
  { term: 'In progress', explanation: 'Work someone or an agent is actively working on right now.' },
  { term: 'Can start', explanation: 'Nothing stands in its way.' },
  { term: 'Waiting for its turn', explanation: 'Something before it is not finished yet, and that work is moving. This is normal.' },
  { term: 'Stuck', explanation: 'Cannot go on until somebody decides or solves something.' },
  { term: 'Postponed', explanation: 'Set aside on purpose. Still counted as not done.' },
  { term: 'Closed', explanation: 'The plan was finished and filed away (OpenSpec calls this archived).' },
  { term: 'Needs a decision', explanation: 'A question waiting for a person.' },
]

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString('en-GB')} ${count === 1 ? singular : pluralForm}`
}
