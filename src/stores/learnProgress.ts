import type { HelpAudience } from '../lib/help'
import { introduction, stepsFor, type IntroductionId } from '../lib/learn'
import { useLearnStore, type IntroductionProgress } from './learn'

// Not part of ./learn, which every start loads: this file brings the texts of all introductions.

function update(id: IntroductionId, change: (old: IntroductionProgress) => IntroductionProgress) {
  useLearnStore.setState(({ progress }) => {
    const old = progress[id] ?? { step: introduction(id).steps[0].id, done: [] }
    return { progress: { ...progress, [id]: change(old) } }
  })
}

export const goToStep = (id: IntroductionId, step: string) => update(id, old => ({ ...old, step }))

export const finishStep = (id: IntroductionId, step: string) =>
  update(id, old => (old.done.includes(step) ? old : { ...old, done: [...old.done, step] }))

/** What the progress means for one reader. Steps that no longer exist do not count. */
export function readProgress(id: IntroductionId, progress: IntroductionProgress | undefined, audience: HelpAudience) {
  const steps = stepsFor(introduction(id), audience)
  const done = new Set(steps.filter(step => progress?.done.includes(step.id)).map(step => step.id))
  const index = Math.max(0, steps.findIndex(step => step.id === progress?.step))
  return { steps, done, index, isStarted: progress !== undefined, isFinished: done.size === steps.length }
}
