import { useState } from 'react'
import type { AnswerThen } from '../../bindings'
import type { NeedItem } from '../../lib/needs-you/items'
import { textWithoutOptions } from '../../lib/needs-you/options'
import { cn } from '../../lib/cn'
import { useTextDraft } from '../../stores/textDrafts'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'
import { Conversation } from './Conversation'
import { ActionError, DetailLayout, OpenIssueButton, ViewOnlyNote, type DetailProps } from './NeedDetail'
import { PutOffMenu } from './PutOffMenu'
import { TextBox } from './TextBox'
import { choiceKey, draftKey } from './useNeedActions'

const OTHER = 'other'
/** The button that was used is gone: the safe one of the confirmation takes over, and back. */
const focusOnMount = (button: HTMLButtonElement | null) => button?.focus()
const optionValue = (label: string) => `option ${label}`

export function QuestionDetail({ item, project, actions }: DetailProps<NeedItem & { kind: 'question' }>) {
  const { issue, options } = item
  const [text, setText] = useTextDraft(draftKey(project, issue.id))
  const [stored, setChoice] = useTextDraft(choiceKey(project, issue.id))
  const [isClosing, setClosing] = useState(false)
  const [hasReturned, setReturned] = useState(false)
  const name = actions.running?.key === item.key ? actions.running.name : null
  const isBusy = actions.running !== null

  const picked = options?.find(option => optionValue(option.label) === stored)
  // Text from before the options were known belongs to "Other".
  const choice = picked ? stored : options && (stored === OTHER || text) ? OTHER : ''
  const own = text.trim()
  const answer = picked ? [picked.label, own].filter(Boolean).join('\n\n') : options && choice !== OTHER ? '' : own
  const canSend = answer !== '' && !isBusy

  // A decision is settled by the answer. Most other questions are asked to go on with the work.
  const main: AnswerThen = item.action === 'decide' ? 'close' : 'hand_back'
  const send = (then: AnswerThen) => { if (canSend) void actions.answer(item, issue.id, answer, then) }
  const button = (then: AnswerThen, label: string) => (
    <Button
      variant={then === main ? 'primary' : 'secondary'} disabled={!canSend} loading={name === then}
      onClick={() => send(then)} aria-describedby={`needs-you-${then}`}
    >
      {label}
    </Button>
  )

  const textBox = (
    <TextBox
      label={picked ? 'Add a reason (optional)' : 'Your answer'} rows={options ? 1 : 3} value={text} readOnly={isBusy} onChange={setText}
      onSend={() => send(main)} sends={main === 'close' ? 'answer and close' : 'answer and hand back'}
    />
  )

  return (
    <DetailLayout footer={actions.isViewOnly ? <ViewOnlyNote /> : isClosing ? (
      <div role="group" aria-label="Close without an answer" className="space-y-3">
        <p className="text-sm">Close {issue.id} without an answer? The person or agent who asked will not get one.{text && ' The text you started will be deleted.'}</p>
        <ActionError actions={actions} itemKey={item.key} />
        <div className="flex flex-wrap gap-2">
          <Button variant="danger" loading={name === 'dismiss'} disabled={isBusy} onClick={() => void actions.closeUnanswered(item, issue.id)}>Close issue</Button>
          <Button variant="ghost" ref={focusOnMount} onClick={() => { setClosing(false); setReturned(true) }}>Keep it open</Button>
        </div>
      </div>
    ) : (
      <>
        {!options && textBox}
        <ActionError actions={actions} itemKey={item.key} />
        <div className="flex flex-wrap items-center gap-2">
          {button('close', 'Answer and close')}
          {button('hand_back', 'Answer and hand back')}
          {!actions.webEditor && <PutOffMenu disabled={isBusy} loading={name === 'put_off'} onChoose={until => void actions.change(item, issue.id, { kind: 'put_off', until })} />}
          {!actions.webEditor && <Button variant="ghost" ref={hasReturned ? focusOnMount : undefined} disabled={isBusy} onClick={() => setClosing(true)}>Close without an answer</Button>}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs text-(--color-fg-muted)">
          <dt className="font-medium">Close</dt>
          <dd id="needs-you-close">Adds your answer and closes the issue. The question is settled.</dd>
          <dt className="font-medium">Hand back</dt>
          <dd id="needs-you-hand_back">Adds your answer as a comment and keeps the issue open, so that work on it goes on.</dd>
        </dl>
      </>
    )}>
      {issue.text ? <MarkdownView source={options ? textWithoutOptions(issue.text) : issue.text} project={project} /> : <p className="text-(--color-fg-muted)">The issue has no description.</p>}
      {/* With the question, so that a long list never pushes the buttons away. */}
      {options && (
        <fieldset disabled={isBusy || actions.isViewOnly}>
          <legend className="mb-1.5 text-xs font-medium text-(--color-fg)">{actions.isViewOnly ? 'Choices' : 'Your choice'}</legend>
          <div className="space-y-1">
            {options.map(option => (
              <Choice key={option.label} name={item.key} label={option.label} detail={option.detail} checked={choice === optionValue(option.label)} onChoose={() => setChoice(optionValue(option.label))} />
            ))}
            {!actions.isViewOnly && <Choice name={item.key} label="Other" detail="Write your own answer" checked={choice === OTHER} onChoose={() => setChoice(OTHER)} />}
          </div>
        </fieldset>
      )}
      {options && choice !== '' && !actions.isViewOnly && textBox}
      {options && issue.text && (
        <details className="text-xs text-(--color-fg-muted)">
          <summary className="min-h-6 cursor-pointer content-center">Show the original text</summary>
          <div className="mt-2 text-sm text-(--color-fg)"><MarkdownView source={issue.text} project={project} /></div>
        </details>
      )}
      <Conversation project={project} id={issue.id} />
      <OpenIssueButton id={issue.id} />
    </DetailLayout>
  )
}

function Choice({ name, label, detail, checked, onChoose }: { name: string; label: string; detail?: string; checked: boolean; onChoose: () => void }) {
  return (
    <label className={cn(
      'flex cursor-pointer items-baseline gap-2 rounded-md border px-3 py-2 text-sm transition-colors',
      checked ? 'border-(--color-accent-border) bg-(--color-accent-subtle)' : 'border-(--color-border) hover:bg-(--color-surface-hi)',
    )}>
      <input type="radio" name={`choice ${name}`} checked={checked} onChange={onChoose} className="translate-y-0.5 accent-(--color-accent)" />
      <span className="min-w-0">
        <span className="font-medium text-(--color-fg)">{label}</span>
        {detail && <span className="text-(--color-fg-muted)"> {detail}</span>}
      </span>
    </label>
  )
}
