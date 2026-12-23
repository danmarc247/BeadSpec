/** Where a change stands, and what to do next, in plain words. */
import type { ChangePlan, PlanArtifact } from '../../bindings'
import type { ReviewProgress } from './review'

export type StageState = 'done' | 'current' | 'waiting' | 'skipped'
export interface Stage { id: string; label: string; state: StageState; detail: string }

export type NextAction = 'review' | 'issues' | 'archive' | null
export interface NextStep { title: string; text: string; action: NextAction }

/** Schemas name their own documents, so any id can appear here. */
export const artifactLabel = (id: string) => {
  const text = id.replace(/[-_]+/g, ' ').trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const isWritten = ({ status }: PlanArtifact) => status === 'done' || status === 'skipped'
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const list = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`

export interface ChangePosition { plan: ChangePlan; review: ReviewProgress; openQuestions: number; isArchived: boolean }

const reviewed = ({ total, accepted, openComments }: ReviewProgress) => accepted === total && openComments === 0
const built = ({ tasks_done, tasks_total }: ChangePlan) => tasks_total > 0 && tasks_done === tasks_total

export function changeStages({ plan, review, isArchived }: ChangePosition): Stage[] {
  const waitingFor = (artifact: PlanArtifact) => artifact.requires.filter(id => !isWritten(plan.artifacts.find(a => a.id === id) ?? artifact))
  const stages: Stage[] = plan.artifacts.map(artifact => {
    const missing = waitingFor(artifact)
    return {
      id: artifact.id,
      label: artifactLabel(artifact.id),
      state: artifact.status === 'done' ? 'done' : artifact.status === 'skipped' ? 'skipped' : missing.length ? 'waiting' : 'current',
      detail: artifact.status === 'done' ? 'Written'
        : artifact.status === 'skipped' ? 'Not needed'
        : missing.length ? `Needs ${list(missing.map(id => id.replace(/[-_]+/g, ' ')))}` : 'Can be written now',
    }
  })
  stages.push({
    id: 'review', label: 'Review',
    state: review.total === 0 ? (plan.planned ? 'skipped' : 'waiting') : reviewed(review) ? 'done' : 'current',
    detail: review.total === 0 ? 'No requirements' : `${review.accepted} of ${review.total} accepted`,
  }, {
    id: 'build', label: 'Build',
    state: built(plan) ? 'done' : plan.planned ? 'current' : 'waiting',
    detail: plan.tasks_total === 0 ? 'No tasks' : `${plan.tasks_done} of ${plan.tasks_total} tasks done`,
  }, {
    id: 'archive', label: 'Archive',
    state: isArchived ? 'done' : built(plan) ? 'current' : 'waiting',
    detail: isArchived ? 'In the main specs' : 'Update the main specs',
  })
  return stages
}

export function nextStep({ plan, review, openQuestions, isArchived }: ChangePosition): NextStep {
  if (isArchived) return { title: 'This change is archived', text: 'Its requirements are part of the main specs.', action: null }
  if (built(plan)) {
    const open = review.total - review.accepted
    return {
      title: 'Archive the change',
      text: `All ${count(plan.tasks_total, 'task')} are done. Archiving moves the requirements into the main specs.${
        open > 0 ? ` You have not accepted ${count(open, 'requirement')}.` : ''}`,
      action: 'archive',
    }
  }
  const missing = plan.artifacts.filter(artifact => !isWritten(artifact))
  if (!plan.planned && missing.length > 0) {
    const ready = missing.filter(artifact => artifact.requires.every(id => plan.artifacts.some(a => a.id === id && isWritten(a))))
    const label = list((ready.length ? ready : missing).map(artifact => artifactLabel(artifact.id).toLowerCase()))
    return {
      title: `Write the ${label}`,
      text: `${missing.length === 1 ? 'One document is' : `${missing.length} documents are`} missing before building can start. Your coding agent can write ${
        ready.length > 1 ? 'these' : 'this one'} with “openspec instructions ${(ready[0] ?? missing[0]).id}”.`,
      action: null,
    }
  }
  if (!reviewed(review) && review.total > 0) {
    const left = review.total - review.accepted
    const parts = [
      left > 0 && `${count(left, 'requirement is', 'requirements are')} not accepted yet`,
      review.openComments > 0 && `${count(review.openComments, 'comment is', 'comments are')} open`,
      openQuestions > 0 && `${count(openQuestions, 'question has', 'questions have')} no answer`,
    ].filter(part => part !== false)
    return { title: 'Review the requirements', text: `${list(parts)}. Settle them before work continues, while changes are cheap.`, action: 'review' }
  }
  const tasks = plan.tasks_total - plan.tasks_done
  return {
    title: plan.tasks_done > 0 ? 'Finish the tasks' : 'Start building',
    text: plan.tasks_total === 0 ? 'The change has no task list to follow.' : `${count(tasks, 'task is', 'tasks are')} open.`,
    action: 'issues',
  }
}
