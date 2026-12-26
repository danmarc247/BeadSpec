import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { CliCommand, CliOutcome, CliProgram } from '../../bindings'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { useCliRuns } from '../../stores/cliRuns'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { Notice } from '../openspec/parts'
import { Button, type ButtonProps } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field, TextInput } from '../ui/Field'
import { ArgumentField, OptionField, QuestionButton, QuestionText } from './CommandForm'
import { addressOf, isNeeded, missing, opensTerminal, toRequest, type CliDraft, type CliPlace } from './form'
import { RunResult } from './RunResult'
import { useCommandRun, useRefusal } from './useCommandRun'

interface NextStep {
  label: string
  /** Changes what was used for the first run. An empty value takes an option away. */
  preset: Partial<CliDraft>
  intro: ReactNode
}

interface CommandActionProps extends Pick<ButtonProps, 'variant' | 'size' | 'className' | 'disabled' | 'leadingIcon' | 'aria-label'> {
  program: CliProgram
  /** The command without the program, such as `rig remove`. */
  command: string
  place: CliPlace
  /** Values that are known here. They are not asked for. */
  preset?: Partial<CliDraft>
  /** Arguments and options to ask for, by name. Others stay at what the program uses. */
  fields?: readonly string[]
  /** Values the fields start with. */
  suggested?: Partial<CliDraft>
  /** Arguments and options that have to be filled in here, besides what the program insists on. */
  needed?: readonly string[]
  /** Offers these values for an option. */
  choices?: Record<string, string[]>
  /** Fields for a folder of this computer, which can also be chosen in a dialog. */
  folders?: readonly string[]
  /** Has to be typed before the command runs, for something that is lost for good. */
  confirm?: string
  /** Explains the command here. Otherwise its own description is shown. */
  intro?: ReactNode
  /** Offered after a run without an error, such as the deletion after its preview. */
  next?: readonly NextStep[]
  /** The command ended without an error. */
  onDone?: (outcome: CliOutcome) => void
  /** The button. Ends with “…” when something is asked. */
  children: ReactNode
}

/** A button for one command of the list, in the place where it is needed. */
export function CommandAction({ program, command, place, preset, fields = [], suggested, needed, choices, folders, confirm, intro, next, onDone, children, ...button }: CommandActionProps) {
  const [open, setOpen] = useState(false)
  const refusalOf = useRefusal(place)
  const listed = useListedCommand(program, command, useIsViewOnly(addressOf(place))).command
  // An option that is asked for can still make it a command that only reads.
  const canRead = listed?.flags.some(flag => fields.includes(flag.name) && flag.risk === 'read')
  const refusal = listed && !canRead ? refusalOf(listed, { args: { ...preset?.args }, flags: { ...preset?.flags } }) : null
  return (
    <>
      <Button size="sm" {...button} {...(refusal && { disabled: true, title: refusal })} onClick={() => setOpen(true)}>{children}</Button>
      {open && <CommandDialog {...{ program, command, place, preset, fields, suggested, needed, choices, folders, confirm, intro, next, onDone }} onClose={() => setOpen(false)} />}
    </>
  )
}

type CommandDialogProps = Omit<CommandActionProps, keyof ButtonProps> & { onClose: () => void }

function useListedCommand(program: CliProgram, name: string, enabled = true) {
  const list = useQuery({ queryKey: ['cli-commands', program], queryFn: () => commands.listCliCommands(program), staleTime: Infinity, enabled })
  return { list, command: list.data?.commands.find(other => other.path.join(' ') === name) }
}

/** The same without the button, for a menu or a dialog that opens it. */
export function CommandDialog({ command: name, ...props }: CommandDialogProps) {
  const { list, command } = useListedCommand(props.program, name)
  if (command) return <Steps command={command} {...props} />
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) props.onClose() }}>
      <Dialog.Content size="form">
        <Dialog.Header>{props.program} {name}</Dialog.Header>
        <Dialog.Body>
          {list.isPending
            ? <p role="status">Reading the commands…</p>
            : <Notice tone="danger" role="alert">{list.error ? errorMessage(list.error) : 'BeadSpec+ does not know this command.'}</Notice>}
        </Dialog.Body>
      </Dialog.Content>
    </Dialog.Root>
  )
}

/** Fields, then the question, then the result, all in one dialog. */
function Steps({ program, command: listed, place, preset, fields = [], suggested, needed = [], choices, folders = [], confirm, intro, next, onDone, onClose }: Omit<CommandDialogProps, 'command'> & { command: CliCommand }) {
  const id = useId()
  const command = { ...listed, needs: [...listed.needs, ...needed.map(name => [listed.args.some(arg => arg.name === name) ? name : `--${name}`])] }
  const [entered, setEntered] = useState<CliDraft>({ args: { ...suggested?.args }, flags: { ...suggested?.flags } })
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [following, setFollowing] = useState<NextStep | null>(null)
  const { check, terminal, run, question, setQuestion, line, token, reset } = useCommandRun(program, command, outcome => {
    if (outcome.end === 'finished' && outcome.exit_code === 0) onDone?.(outcome)
  })
  const result = useCliRuns(state => state.runs.find(other => other.token === token))
  const draft: CliDraft = { args: { ...entered.args, ...preset?.args }, flags: { ...entered.flags, ...preset?.flags } }
  const args = command.args.filter(argument => fields.includes(argument.name))
  const flags = command.flags.filter(flag => fields.includes(flag.name)).map(flag => ({ ...flag, choices: choices?.[flag.name] ?? flag.choices }))
  const hasFields = args.length + flags.length > 0
  const isTerminal = opensTerminal(command, draft)
  const isBusy = check.isPending || terminal.isPending
  const refusalOf = useRefusal(place)
  const after = (step: NextStep): CliDraft => ({ args: { ...draft.args, ...step.preset.args }, flags: { ...draft.flags, ...step.preset.flags } })
  const refusal = refusalOf(command, following ? after(following) : draft)
  const change = (kind: 'args' | 'flags', name: string, value: string) => setEntered(now => ({ ...now, [kind]: { ...now[kind], [name]: value } }))
  const start = () => {
    const reason = missing(command, draft, isTerminal)
    setProblem(reason)
    if (!reason) check.mutate(toRequest(program, command, draft, place))
  }
  // With nothing to enter, the question is the first step.
  const wasStarted = useRef(false)
  useEffect(() => {
    if (hasFields || refusal || wasStarted.current) return
    wasStarted.current = true
    start()
  })
  const back = () => { reset(); setProblem(null); setTyped(''); setFollowing(null) }
  const goOn = (step: NextStep) => {
    reset()
    setFollowing(step)
    check.mutate(toRequest(program, command, after(step), place))
  }
  const about = <div className="text-(--color-fg-muted)">{(following ? following.intro : intro) ?? <p className="whitespace-pre-line">{command.description.split('\n\n')[0]}</p>}</div>
  const isOver = result !== undefined || terminal.isSuccess
  const isDone = result?.state === 'ended' && result.outcome?.end === 'finished' && result.outcome.exit_code === 0
  const nextSteps = !following && isDone ? next ?? [] : []

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !isBusy) onClose() }}>
      <Dialog.Content size="form">
        <Dialog.Header>{command.title}</Dialog.Header>
        <Dialog.Body className="space-y-4">
          {result ? <RunResult run={result} open />
            : terminal.isSuccess ? <p role="status">The command is open in your terminal.</p>
            : question ? (
              <>
                {(following || !hasFields) && about}
                <QuestionText preview={question.preview} />
                {confirm && (
                  <Field id={`${id}-confirm`} label={`Type “${confirm}” to confirm`}>
                    <TextInput id={`${id}-confirm`} type="text" autoComplete="off" spellCheck={false} value={typed} onChange={event => setTyped(event.target.value)} />
                  </Field>
                )}
              </>
            )
            : (
              <form id={id} className="space-y-4" onSubmit={event => { event.preventDefault(); start() }}>
                {about}
                {!following && args.map(argument => (
                  <Fragment key={argument.name}>
                    <ArgumentField id={`${id}-arg-${argument.name}`} argument={argument} isNeeded={isNeeded(command, argument.name)} value={entered.args[argument.name] ?? ''} onChange={value => change('args', argument.name, value)} />
                    {folders.includes(argument.name) && <ChooseFolder start={place.projectPath} onChoose={path => change('args', argument.name, path)} />}
                  </Fragment>
                ))}
                {!following && flags.map(flag => (
                  <Fragment key={flag.name}>
                    <OptionField id={`${id}-${flag.name}`} flag={flag} isNeeded={isNeeded(command, `--${flag.name}`)} value={entered.flags[flag.name] ?? ''} onChange={value => change('flags', flag.name, value)} />
                    {folders.includes(flag.name) && <ChooseFolder start={place.projectPath} onChoose={path => change('flags', flag.name, flag.many ? [entered.flags[flag.name], path].filter(Boolean).join('\n') : path)} />}
                  </Fragment>
                ))}
                {problem && <p role="alert" className="text-(--color-danger-fg)">{problem}</p>}
                {check.error && <Notice tone="danger" role="alert">{errorMessage(check.error)}</Notice>}
                {terminal.error && <Notice tone="danger" role="alert">{errorMessage(terminal.error)}</Notice>}
                {line && (command.mode === 'agent' || terminal.isError) && <CopyCommand command={line} />}
              </form>
            )}
          {refusal && !isOver && <Notice tone="info">{refusal}</Notice>}
          {isTerminal && command.why && !isOver && <Notice tone="info">{command.why}</Notice>}
        </Dialog.Body>
        <Dialog.Footer>
          {isOver ? (
            <>
              {hasFields && result?.state !== 'running' && <Button onClick={back}>Back</Button>}
              <Button variant={nextSteps.length > 0 ? 'secondary' : 'primary'} onClick={onClose}>Close</Button>
              {nextSteps.map(step => <Button key={step.label} variant="danger" disabled={refusalOf(command, after(step)) !== null} title={refusalOf(command, after(step)) ?? undefined} onClick={() => goOn(step)}>{step.label}</Button>)}
            </>
          ) : question ? (
            <>
              <Button disabled={isBusy} onClick={() => (hasFields && !following ? setQuestion(null) : onClose())}>{hasFields && !following ? 'Back' : 'Cancel'}</Button>
              <QuestionButton question={question} isOpening={terminal.isPending} disabled={refusal !== null || (confirm !== undefined && typed.trim() !== confirm)} onRun={() => void run(question)} onTerminal={() => terminal.mutate(question)} />
            </>
          ) : (
            <>
              <Button disabled={isBusy} onClick={onClose}>Cancel</Button>
              <Button type={following ? 'button' : 'submit'} form={id} onClick={following ? () => goOn(following) : undefined} variant="primary" disabled={refusal !== null} loading={check.isPending}>{command.risk === 'read' && !isTerminal ? 'Run' : 'Review…'}</Button>
            </>
          )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}

function ChooseFolder({ start, onChoose }: { start: string | null; onChoose: (path: string) => void }) {
  const pick = useMutation({ mutationFn: () => unwrap(commands.pickFolder(start)), onSuccess: path => { if (path) onChoose(path) } })
  return (
    <div>
      <Button size="sm" loading={pick.isPending} onClick={() => pick.mutate()}>Choose folder…</Button>
      {pick.error && <p role="alert" className="mt-1 text-(--color-danger-fg)">{errorMessage(pick.error)}</p>}
    </div>
  )
}
