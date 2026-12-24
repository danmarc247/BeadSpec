import { canGoUnanswered, updateQuestions, type UpdateAnswer, type UpdatePlan } from '../../lib/openspec/updatePlan'
import { CommandAction } from '../cli/CommandAction'
import { Choice } from '../ui/Choice'
import { Notice } from './parts'

const ANSWERS: { value: UpdateAnswer; label: string; text: string }[] = [
  { value: 'unanswered', label: 'Update without an answer', text: 'OpenSpec does what is written below each question.' },
  { value: 'force', label: 'Replace and remove (--force)', text: 'Replaces edited skills and removes files of older versions. Skills stay where they are.' },
]

/** What `openspec update` would ask at a terminal, with the ways to answer it. */
export function UpdateQuestions({ project, plan, answer, disabled, onAnswer }: {
  project: string; plan: UpdatePlan; answer: UpdateAnswer | null; disabled: boolean; onAnswer: (answer: UpdateAnswer) => void
}) {
  return (
    <Notice tone="warning">
      <p className="font-medium">OpenSpec would ask before this update.</p>
      <ul className="mt-2 space-y-2">
        {updateQuestions(plan).map(({ text, unanswered }) => (
          <li key={text}><p>{text}</p><p className="text-xs text-(--color-fg-muted)">Without an answer: {unanswered}</p></li>
        ))}
      </ul>
      <fieldset disabled={disabled} className="mt-3 space-y-2">
        <legend className="mb-2">How should it continue?</legend>
        {ANSWERS.filter(({ value }) => value === 'force' || canGoUnanswered(plan)).map(({ value, label, text }) => (
          <Choice key={value} name="openspec-update-answer" value={value} checked={answer === value} onChoose={() => onAnswer(value)}>
            <span className="min-w-0 flex-1"><span className="block font-medium">{label}</span><span className="block text-xs text-(--color-fg-muted)">{text}</span></span>
          </Choice>
        ))}
      </fieldset>
      <p className="mt-3 mb-2">To answer each question yourself, run the update in a terminal.</p>
      <CommandAction program="openspec" command="update" place={{ projectPath: project }} disabled={disabled}>Answer in a terminal</CommandAction>
    </Notice>
  )
}
