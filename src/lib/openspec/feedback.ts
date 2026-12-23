/** Turns review comments into instructions for a coding agent. */
import type { ReviewComment } from '../../bindings'
import type { OpenQuestion } from './openQuestions'
import type { ReviewChange, ReviewItem } from './review'

export interface Feedback {
  change: ReviewChange
  items: ReviewItem[]
  /** Comments whose requirement is gone. */
  orphans?: ReviewComment[]
  questions?: OpenQuestion[]
}

const quote = (text: string) => text.trim().split(/\r?\n/).map(line => `> ${line}`.trimEnd()).join('\n')

/** Number of comments the prompt would contain. */
export const feedbackCount = ({ items, orphans = [] }: Pick<Feedback, 'items' | 'orphans'>) =>
  items.reduce((sum, item) => sum + item.openComments, 0) + orphans.filter(comment => !comment.resolved).length

/**
 * A prompt that any coding agent can follow without having seen the review.
 * Only open comments are included.
 */
export function buildFeedbackPrompt({ change, items, orphans = [], questions = [] }: Feedback): string {
  const parts = [
    `Revise the OpenSpec change \`${change.change}\` according to my review comments.`,
    'Edit only the files of this change. Do not write code yet. If a comment is unclear or you disagree, ask me instead of guessing.',
  ]
  let number = 0
  const comment = ({ scenario, body }: ReviewComment) =>
    `${++number}. ${scenario ? `Scenario “${scenario}”` : 'Whole requirement'}:\n\n${quote(body)}`

  const byFile = new Map<string, ReviewItem[]>()
  for (const item of items) {
    if (item.openComments === 0) continue
    byFile.set(item.path, [...(byFile.get(item.path) ?? []), item])
  }
  for (const [path, commented] of byFile) {
    parts.push(`## ${path}`)
    for (const { requirement, comments } of commented) {
      parts.push(`### Requirement: ${requirement.name}`, ...comments.filter(c => !c.resolved).map(comment))
    }
  }

  const homeless = orphans.filter(c => !c.resolved)
  if (homeless.length > 0) {
    parts.push('## Requirements that are no longer in the change')
    for (const c of homeless) {
      const [capability, name] = c.requirement.split('\n')
      parts.push(`### ${name} (${capability})`, comment(c))
    }
  }

  if (questions.length > 0) {
    parts.push('## Open questions', 'These questions have no answer yet. Ask me about each one and write my answer next to it.')
    parts.push(questions.map(q => `- ${q.question} (${q.path}, line ${q.line + 1})`).join('\n'))
  }

  const accepted = items.filter(item => item.state === 'accepted' && item.openComments === 0)
  if (accepted.length > 0) {
    parts.push('## Accepted requirements', 'I accepted these. Do not change their text unless a comment above makes it necessary, and tell me if you do.')
    parts.push(accepted.map(item => `- ${item.requirement.name} (${item.capability})`).join('\n'))
  }

  parts.push('## When you are done', `Run \`openspec validate ${change.change} --strict\` and fix what it reports. Then answer each numbered comment in one sentence: what you changed, or why not.`)
  return `${parts.join('\n\n')}\n`
}
