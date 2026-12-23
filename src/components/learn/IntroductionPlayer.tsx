import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../../contexts/SettingsContext'
import { cn } from '../../lib/cn'
import { findTopic, wordingFor, type HelpAudience, type Wording } from '../../lib/help'
import { introduction, introductionsFor, type IntroductionId, type Step } from '../../lib/learn'
import { openHelp, topicPage } from '../../stores/help'
import { closeLearn, finishStep, goToStep, openIntroduction, readProgress, useLearnStore } from '../../stores/learn'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Tooltip } from '../ui/Tooltip'
import { SampleFrame } from './SampleFrame'
import { useSample } from './useSample'

/** One introduction: the steps on the left, the app with the sample project on the right. */
export function IntroductionPlayer({ id, audience }: { id: IntroductionId; audience: HelpAudience }) {
  const intro = introduction(id)
  const stored = useLearnStore(state => state.progress[id])
  const { steps, done, index } = readProgress(id, stored, audience)
  const [isAtEnd, setAtEnd] = useState(false)
  const { settings } = useSettings()
  const step = steps[index]
  const sample = useSample(step, { role: audience, theme: settings.theme, density: settings.density, tracker: intro.tracker }, () => finishStep(id, step.id))
  const heading = useRef<HTMLHeadingElement>(null)
  const read = (text: Wording) => wordingFor(text, audience)
  const isLast = index === steps.length - 1

  // The reader starts at the text, also after moving to another step.
  useEffect(() => { heading.current?.focus() }, [step.id, isAtEnd])

  // The way between the two halves for the keyboard. The sample is a window of its own, so both listen.
  const { frame, status } = sample

  // A window that opens in the sample takes the focus, but the reader is still at the text.
  useEffect(() => {
    if (status !== 'ready' || document.activeElement !== frame.current) return
    window.focus()
    heading.current?.focus()
  }, [status, frame])

  useEffect(() => {
    const inner = status === 'ready' ? frame.current?.contentWindow : null
    const swap = (event: KeyboardEvent) => {
      if (event.key !== 'F6') return
      event.preventDefault()
      if (event.view === inner) {
        window.focus()
        heading.current?.focus()
      } else inner?.focus()
    }
    window.addEventListener('keydown', swap)
    inner?.addEventListener('keydown', swap)
    return () => {
      window.removeEventListener('keydown', swap)
      inner?.removeEventListener('keydown', swap)
    }
  }, [frame, status])

  const goTo = (target: number) => {
    setAtEnd(false)
    goToStep(id, steps[target].id)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col @wide:flex-row">
      <div className="flex max-h-[45%] min-h-0 shrink-0 flex-col border-(--color-border) @max-wide:border-b @wide:max-h-none @wide:w-[23rem] @wide:border-r">
        <div className="shrink-0 px-5 pt-4">
          <Button variant="link" size="xs" className="px-0 text-sm font-normal" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={() => openIntroduction()}>All introductions</Button>
          <p className="mt-1 text-sm font-medium text-(--color-fg-muted)">{read(intro.title)}</p>
          <StepList steps={steps} done={done} current={isAtEnd ? -1 : index} read={read} onSelect={goTo} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-5">
          {isAtEnd
            ? <End id={id} audience={audience} missing={steps.filter(entry => !done.has(entry.id))} read={read} headingRef={heading} onStep={entry => goTo(steps.indexOf(entry))} />
            : (
              <>
                <h3 ref={heading} tabIndex={-1} className="text-lg leading-snug font-semibold text-balance outline-none">
                  <span className="sr-only">Step {index + 1} of {steps.length}: </span>{read(step.title)}
                </h3>
                <MarkdownView source={read(step.text)} project={null} className="learn-text mt-2 text-(--color-fg-muted)" />
                <Task step={step} isDone={sample.isDone} read={read} />
                {audience === 'developer' && step.commands && <Commands key={step.id} commands={step.commands} />}
                <More topic={step.topic} audience={audience} />
              </>
            )}
        </div>
        <div className="flex shrink-0 items-center gap-2 border-t border-(--color-border) px-5 py-3">
          <Button size="sm" disabled={index === 0 && !isAtEnd} onClick={() => (isAtEnd ? setAtEnd(false) : goTo(index - 1))}>Back</Button>
          {!isAtEnd && (
            <Button size="sm" variant="ghost" disabled={sample.status !== 'ready' || sample.isDone} onClick={sample.point}>Show me where</Button>
          )}
          {!isAtEnd && (
            <Button size="sm" variant={sample.isDone ? 'primary' : 'secondary'} className="ml-auto" onClick={() => (isLast ? setAtEnd(true) : goTo(index + 1))}>
              {isLast ? 'Finish' : 'Next'}
            </Button>
          )}
        </div>
      </div>
      <SampleFrame
        frame={sample.frame} frameKey={sample.frameKey} address={sample.address} status={sample.status}
        note={intro.sample} onRestart={sample.restart}
      />
    </div>
  )
}

function StepList({ steps, done, current, read, onSelect }: {
  steps: readonly Step[]; done: ReadonlySet<string>; current: number; read: (text: Wording) => string; onSelect: (index: number) => void
}) {
  return (
    <nav aria-label="Steps" className="mt-2">
      <ol className="flex gap-1">
        {steps.map((step, index) => {
          const isDone = done.has(step.id)
          const title = read(step.title)
          return (
            <li key={step.id} className="flex-1">
              <Tooltip label={`${index + 1}. ${title}`}>
                <Button
                  variant="ghost" size="xs"
                  aria-label={`Step ${index + 1}: ${title}${isDone ? ', done' : ''}`}
                  aria-current={index === current ? 'step' : undefined}
                  onClick={() => onSelect(index)}
                  className={cn(
                    'h-7 w-full justify-center border-0 px-0 text-xs tabular-nums',
                    index === current ? 'bg-(--color-accent-subtle) text-(--color-accent-text)' : isDone ? 'text-(--color-success-fg)' : 'text-(--color-fg-subtle)',
                  )}
                >
                  {isDone ? <Icon name="Check" size="sm" /> : index + 1}
                </Button>
              </Tooltip>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function Task({ step, isDone, read }: { step: Step; isDone: boolean; read: (text: Wording) => string }) {
  return (
    <div className="mt-4 rounded-lg bg-(--color-surface-hi) px-4 py-3">
      <p className="flex items-center gap-2 text-xs font-medium text-(--color-fg-muted)">
        <Icon name={isDone ? 'CircleCheck' : 'MousePointerClick'} size="sm" className={isDone ? 'text-(--color-success-fg)' : 'text-(--color-accent-text)'} />
        {isDone ? 'Done' : 'Try it'}
      </p>
      <MarkdownView source={read(step.task)} project={null} className="learn-text mt-1" />
      <div role="status">
        {isDone && <MarkdownView source={read(step.done)} project={null} className="learn-text mt-3 border-t border-(--color-border-strong) pt-3" />}
      </div>
    </div>
  )
}

function Commands({ commands }: { commands: NonNullable<Step['commands']> }) {
  return (
    <details className="group mt-4 text-sm">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm text-(--color-fg-muted) hover:text-(--color-fg)">
        <Icon name="ChevronRight" size="sm" className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />In a terminal
      </summary>
      <ul className="mt-2 space-y-3">
        {commands.map(({ command, does, changes }) => (
          <li key={command}>
            <CopyCommand command={command} />
            <MarkdownView className="learn-text mt-1 text-xs text-(--color-fg-muted)" source={`${does} ${changes ? `**Changes data:** ${changes}` : 'Only reads.'}`} project={null} />
          </li>
        ))}
      </ul>
    </details>
  )
}

/** The help opens next to the reader's own work, so the Learn page closes. The step is remembered. */
function More({ topic, audience }: { topic: Step['topic']; audience: HelpAudience }) {
  const entry = findTopic(topic, audience)
  if (!entry) return null
  const open = () => {
    closeLearn()
    openHelp(topicPage(topic))
  }
  return (
    <Button variant="link" size="xs" className="mt-4 h-auto px-0 text-left text-sm font-normal whitespace-normal" leadingIcon={<Icon name="BookOpen" size="sm" />} onClick={open}>
      Help: {entry.topic.title}
    </Button>
  )
}

function End({ id, audience, missing, read, headingRef, onStep }: {
  id: IntroductionId
  audience: HelpAudience
  missing: readonly Step[]
  read: (text: Wording) => string
  headingRef: React.RefObject<HTMLHeadingElement | null>
  onStep: (step: Step) => void
}) {
  const progress = useLearnStore(state => state.progress)
  const next = introductionsFor(audience).find(other => other.id !== id && !readProgress(other.id, progress[other.id], audience).isFinished)
  return (
    <>
      <h3 ref={headingRef} tabIndex={-1} className="text-lg leading-snug font-semibold outline-none">{missing.length === 0 ? 'All steps done' : 'You are at the end'}</h3>
      {missing.length > 0 && (
        <>
          <p className="mt-2 text-sm text-(--color-fg-muted)">You have not tried {missing.length === 1 ? 'this step' : 'these steps'} yet:</p>
          <ul className="mt-1">
            {missing.map(step => (
              <li key={step.id}><Button variant="link" size="sm" className="h-auto px-0 py-1 text-left whitespace-normal" onClick={() => onStep(step)}>{read(step.title)}</Button></li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-5 flex flex-col items-start gap-2">
        {next && <Button variant="primary" size="sm" className="h-auto py-1.5 text-left whitespace-normal" onClick={() => openIntroduction(next.id)}>Next: {read(next.title)}</Button>}
        <Button size="sm" onClick={closeLearn}>Back to my project</Button>
      </div>
    </>
  )
}
