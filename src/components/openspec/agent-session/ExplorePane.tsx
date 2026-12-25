import { useState } from 'react'
import type { AgentDriverKind, AgentRunSummary } from '../../../bindings'
import { cn } from '../../../lib/cn'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Chip, Notice } from '../parts'
import {
  DRIVER_LABELS,
  type SessionDecision,
  type SessionMessage,
  type SessionNote,
  type SessionQuestion,
} from './agentSessionUtils'

interface ExplorePaneProps {
  change: string
  activeRun: AgentRunSummary | null
  driver: AgentDriverKind
  onDriverChange: (driver: AgentDriverKind) => void
  externalConfirmed: boolean
  onExternalConfirmedChange: (confirmed: boolean) => void
  messages: readonly SessionMessage[]
  notes: readonly SessionNote[]
  questions: readonly SessionQuestion[]
  decisions: readonly SessionDecision[]
  warnings: readonly string[]
  isBusy: boolean
  onStartExplore: (prompt: string) => void
  onSendMessage: (text: string) => void
  onAnswerQuestion: (requestId: string, answer: string) => void
  onAddUserNote: (title: string, body: string) => void
  onConfirmDecision: (id: string) => void
  onOpenDraft: () => void
}

const INPUT_CLASS =
  'block w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-2 text-sm text-(--color-fg) placeholder:text-(--color-fg-subtle) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-accent)'

export function ExplorePane({
  change,
  activeRun,
  driver,
  onDriverChange,
  externalConfirmed,
  onExternalConfirmedChange,
  messages,
  notes,
  questions,
  decisions,
  warnings,
  isBusy,
  onStartExplore,
  onSendMessage,
  onAnswerQuestion,
  onAddUserNote,
  onConfirmDecision,
  onOpenDraft,
}: ExplorePaneProps) {
  const [composer, setComposer] = useState('')
  const [showSidebar, setShowSidebar] = useState(false)
  const [noteTitle, setNoteTitle] = useState('')
  const [noteBody, setNoteBody] = useState('')
  const [addingNote, setAddingNote] = useState(false)
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({})
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({})

  const isRunning = activeRun?.status === 'running' || activeRun?.status === 'waiting_for_input'
  const isExternal = DRIVER_LABELS[driver].external
  const canStart = !isBusy && (!isExternal || externalConfirmed)
  const openQuestions = questions.filter(q => q.answered === null)
  const settledQuestions = questions.filter(q => q.answered !== null)

  const submitPrompt = () => {
    const text = composer.trim() || `Explore requirements, risks, and open questions for ${change}.`
    if (isRunning) {
      onSendMessage(text)
    } else {
      if (!canStart) return
      onStartExplore(text)
    }
    setComposer('')
  }

  const submitNewNote = () => {
    const title = noteTitle.trim()
    if (!title) return
    onAddUserNote(title, noteBody.trim())
    setNoteTitle('')
    setNoteBody('')
    setAddingNote(false)
  }

  const submitQuestion = (question: SessionQuestion) => {
    const selected = draftAnswers[question.request_id]
    const answer = selected === '__custom__'
      ? (customAnswers[question.request_id] ?? '').trim()
      : (selected ?? question.options[0]?.label ?? '').trim()
    if (!answer) return
    onAnswerQuestion(question.request_id, answer)
  }

  const sidebarBody = (
    <div className="space-y-5 p-4" data-tour="openspec-agent-notes-sidebar">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-(--color-fg)">Notes & Decisions</h3>
        <Button
          size="xs"
          variant="ghost"
          leadingIcon={<Icon name="Plus" size="sm" />}
          onClick={() => setAddingNote(open => !open)}
        >
          Add note
        </Button>
      </div>

      {addingNote && (
        <div className="space-y-2 rounded-lg border border-(--color-border-strong) bg-(--color-bg) p-3">
          <label className="block text-xs font-medium text-(--color-fg)">
            Note title
            <input
              type="text"
              value={noteTitle}
              onChange={event => setNoteTitle(event.target.value)}
              placeholder="Constraint or observation"
              className={cn(INPUT_CLASS, 'mt-1 py-1.5 text-xs')}
            />
          </label>
          <label className="block text-xs font-medium text-(--color-fg)">
            Details (optional)
            <textarea
              rows={2}
              value={noteBody}
              onChange={event => setNoteBody(event.target.value)}
              placeholder="Why this matters for the plan"
              className={cn(INPUT_CLASS, 'mt-1 resize-y py-1.5 text-xs')}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button size="xs" variant="ghost" onClick={() => setAddingNote(false)}>Cancel</Button>
            <Button size="xs" variant="primary" disabled={!noteTitle.trim()} onClick={submitNewNote}>Save note</Button>
          </div>
        </div>
      )}

      {/* Open questions */}
      <section aria-label="Open questions" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-(--color-fg-subtle)">
            Open questions ({openQuestions.length})
          </h4>
        </div>
        {openQuestions.length === 0 ? (
          <p className="text-xs text-(--color-fg-muted)">No open questions from this session.</p>
        ) : (
          <ul className="space-y-3">
            {openQuestions.map(q => {
              const current = draftAnswers[q.request_id] ?? ''
              return (
                <li
                  key={q.request_id}
                  data-testid={`open-question-${q.question_id}`}
                  className="space-y-2.5 rounded-lg border border-(--color-border-strong) bg-(--color-surface) p-3 text-sm"
                >
                  <p className="font-medium text-(--color-fg)">{q.prompt}</p>
                  {q.why && <p className="text-xs text-(--color-fg-muted)">{q.why}</p>}
                  <div className="space-y-1.5" role="radiogroup" aria-label={q.prompt}>
                    {q.options.map(option => {
                      const isRecommended = q.recommended === option.id
                      const checked = current === option.label
                      return (
                        <label
                          key={option.id}
                          className={cn(
                            'flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors',
                            checked
                              ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-fg)'
                              : 'border-(--color-border) bg-(--color-bg) text-(--color-fg) hover:bg-(--color-surface-hi)',
                          )}
                        >
                          <input
                            type="radio"
                            name={`q-${q.request_id}`}
                            value={option.label}
                            checked={checked}
                            onChange={() => setDraftAnswers(prev => ({ ...prev, [q.request_id]: option.label }))}
                            className="mt-0.5 accent-(--color-accent)"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5 font-medium">
                              {option.label}
                              {isRecommended && <Chip tone="info">Recommended</Chip>}
                            </span>
                            {option.description && (
                              <span className="mt-0.5 block text-(--color-fg-muted)">{option.description}</span>
                            )}
                          </span>
                        </label>
                      )
                    })}
                    <label
                      className={cn(
                        'flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors',
                        current === '__custom__'
                          ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-fg)'
                          : 'border-(--color-border) bg-(--color-bg) text-(--color-fg) hover:bg-(--color-surface-hi)',
                      )}
                    >
                      <input
                        type="radio"
                        name={`q-${q.request_id}`}
                        value="__custom__"
                        checked={current === '__custom__'}
                        onChange={() => setDraftAnswers(prev => ({ ...prev, [q.request_id]: '__custom__' }))}
                        className="mt-0.5 accent-(--color-accent)"
                      />
                      <span className="min-w-0 flex-1 font-medium">Write my own answer</span>
                    </label>
                  </div>
                  {current === '__custom__' && (
                    <input
                      type="text"
                      aria-label={`Custom answer for ${q.prompt}`}
                      value={customAnswers[q.request_id] ?? ''}
                      onChange={event => setCustomAnswers(prev => ({ ...prev, [q.request_id]: event.target.value }))}
                      placeholder="Enter your answer"
                      className={cn(INPUT_CLASS, 'py-1.5 text-xs')}
                    />
                  )}
                  <div className="flex justify-end">
                    <Button
                      size="xs"
                      variant="primary"
                      disabled={!current || (current === '__custom__' && !(customAnswers[q.request_id] ?? '').trim())}
                      onClick={() => submitQuestion(q)}
                    >
                      Submit answer
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {settledQuestions.length > 0 && (
          <details className="text-xs text-(--color-fg-muted)">
            <summary className="cursor-pointer font-medium">
              {settledQuestions.length} answered {settledQuestions.length === 1 ? 'question' : 'questions'}
            </summary>
            <ul className="mt-2 space-y-1.5">
              {settledQuestions.map(q => (
                <li key={q.request_id} className="rounded border border-(--color-border) bg-(--color-bg) px-2.5 py-1.5">
                  <p className="font-medium text-(--color-fg)">{q.prompt}</p>
                  <p className="text-(--color-fg-muted)">Answer: {q.answered}</p>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {/* Decisions */}
      <section aria-label="Decisions" className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-(--color-fg-subtle)">
          Decisions ({decisions.length})
        </h4>
        {decisions.length === 0 ? (
          <p className="text-xs text-(--color-fg-muted)">No decisions recorded yet.</p>
        ) : (
          <ul className="space-y-2">
            {decisions.map(decision => (
              <li
                key={decision.id}
                className="space-y-1.5 rounded-lg border border-(--color-border) bg-(--color-surface) p-2.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="flex items-start gap-1.5 font-medium text-(--color-fg)">
                    <Icon
                      name={decision.confirmed_by_user ? 'CircleCheck' : 'CircleDot'}
                      size="sm"
                      className={cn(
                        'mt-0.5 shrink-0',
                        decision.confirmed_by_user ? 'text-(--color-success)' : 'text-(--color-warning)',
                      )}
                    />
                    <span>{decision.title}</span>
                  </span>
                  {decision.confirmed_by_user ? (
                    <Chip tone="success">Confirmed</Chip>
                  ) : (
                    <Button size="xs" variant="secondary" onClick={() => onConfirmDecision(decision.id)}>
                      Confirm
                    </Button>
                  )}
                </div>
                {decision.why && <p className="text-(--color-fg-muted)">{decision.why}</p>}
                {!decision.confirmed_by_user && (
                  <p className="text-(--color-fg-subtle)">Proposed by the agent. Confirm to mark as decided.</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Notes */}
      <section aria-label="Notes" className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-(--color-fg-subtle)">
          Notes ({notes.length})
        </h4>
        {notes.length === 0 ? (
          <p className="text-xs text-(--color-fg-muted)">Start exploring or add a note manually.</p>
        ) : (
          <ul className="space-y-2">
            {notes.map(note => (
              <li
                key={note.id}
                className="space-y-1 rounded-lg border border-(--color-border) bg-(--color-surface) p-2.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-(--color-fg)">{note.title}</span>
                  <Chip tone={note.source === 'user' ? 'info' : 'neutral'}>
                    {note.source === 'user' ? 'Yours' : 'Agent'}
                  </Chip>
                </div>
                {note.body && <p className="text-(--color-fg-muted)">{note.body}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="border-t border-(--color-border) pt-3">
        <Button
          size="sm"
          variant="primary"
          className="w-full"
          leadingIcon={<Icon name="FileText" size="sm" />}
          onClick={onOpenDraft}
        >
          Continue to Draft / Outline
        </Button>
      </div>
    </div>
  )

  return (
    <div data-tour="openspec-agent-explore" className="@container flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 @3xl:grid-cols-[minmax(0,1fr)_21rem]">
        {/* Left: Chat stream & composer */}
        <div className="flex min-h-0 min-w-0 flex-col @3xl:border-r @3xl:border-(--color-border)">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--color-border) bg-(--color-surface) px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone="neutral">
                <Icon name="ShieldCheck" size="sm" />
                Plan only: read files, no edits
              </Chip>
              <label className="inline-flex items-center gap-1.5 text-(--color-fg-muted)">
                <span>Agent</span>
                <select
                  aria-label="Explore agent driver"
                  value={driver}
                  disabled={isRunning}
                  onChange={event => onDriverChange(event.target.value as AgentDriverKind)}
                  className="h-7 rounded border border-(--color-border-control) bg-(--color-bg) px-2 text-xs text-(--color-fg) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-accent)"
                >
                  {(Object.keys(DRIVER_LABELS) as AgentDriverKind[]).map(key => (
                    <option key={key} value={key}>{DRIVER_LABELS[key].label}</option>
                  ))}
                </select>
              </label>
            </div>
            <Button
              size="xs"
              variant="secondary"
              className="@3xl:hidden"
              aria-expanded={showSidebar}
              leadingIcon={<Icon name="PanelRightOpen" size="sm" />}
              onClick={() => setShowSidebar(open => !open)}
            >
              Notes ({notes.length + openQuestions.length + decisions.length})
            </Button>
          </div>

          {showSidebar && (
            <div className="max-h-96 overflow-y-auto border-b border-(--color-border) bg-(--color-surface) @3xl:hidden">
              {sidebarBody}
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
            {isExternal && !isRunning && (
              <Notice tone="warning">
                <p className="font-medium text-(--color-fg)">External agent requires confirmation</p>
                <p className="mt-0.5 text-xs text-(--color-fg-muted)">{DRIVER_LABELS[driver].note}</p>
                <label className="mt-2 flex items-center gap-2 text-xs text-(--color-fg)">
                  <input
                    type="checkbox"
                    checked={externalConfirmed}
                    onChange={event => onExternalConfirmedChange(event.target.checked)}
                    className="accent-(--color-accent)"
                  />
                  <span>I confirm starting this external agent in Plan-only mode within the shown limits.</span>
                </label>
              </Notice>
            )}

            {warnings.map((warning, idx) => (
              <Notice key={`${warning}-${idx}`} tone="warning" role="status">
                {warning}
              </Notice>
            ))}

            {messages.length === 0 ? (
              <div className="rounded-lg border border-(--color-border) bg-(--color-surface) p-5 text-sm">
                <h3 className="font-semibold text-(--color-fg)">Explore {change}</h3>
                <p className="mt-1 text-(--color-fg-muted)">
                  Discuss constraints, edge cases, and open questions before editing spec files. BeadSpec+ keeps notes, open questions, and decisions in the side panel.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={!canStart}
                    loading={isBusy}
                    leadingIcon={<Icon name="Play" size="sm" />}
                    onClick={() => onStartExplore(`Explore open questions and trade-offs for ${change}.`)}
                  >
                    Start explore session
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3" role="log" aria-label="Explore conversation" aria-live="polite">
                {messages.map(msg => (
                  <article
                    key={msg.id}
                    className={cn(
                      'rounded-lg border px-3.5 py-2.5 text-sm leading-6',
                      msg.role === 'user'
                        ? 'ml-auto max-w-[90%] border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-fg)'
                        : 'border-(--color-border) bg-(--color-surface) text-(--color-fg)',
                    )}
                  >
                    <p className="mb-1 text-2xs font-medium uppercase tracking-wide text-(--color-fg-subtle)">
                      {msg.role === 'user' ? 'You' : 'Agent'}
                    </p>
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                  </article>
                ))}
              </div>
            )}
          </div>

          <form
            className="border-t border-(--color-border) bg-(--color-surface) p-3"
            onSubmit={event => {
              event.preventDefault()
              submitPrompt()
            }}
          >
            <label htmlFor="explore-composer" className="sr-only">Message for explore session</label>
            <div className="flex items-end gap-2">
              <textarea
                id="explore-composer"
                rows={2}
                value={composer}
                onChange={event => setComposer(event.target.value)}
                placeholder={isRunning ? 'Reply to the agent or add context…' : 'Describe what to explore for this change…'}
                className={cn(INPUT_CLASS, 'min-w-0 flex-1 resize-y')}
              />
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={isRunning ? !composer.trim() : !canStart}
                leadingIcon={<Icon name="Send" size="sm" />}
              >
                {isRunning ? 'Send' : 'Start'}
              </Button>
            </div>
          </form>
        </div>

        {/* Right: Notes, Open Questions, Decisions (always visible on wide screens) */}
        <aside className="hidden min-h-0 overflow-y-auto bg-(--color-surface) @3xl:block">
          {sidebarBody}
        </aside>
      </div>
    </div>
  )
}
