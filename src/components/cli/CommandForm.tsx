import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { CliArgument, CliCommand, CliFlag, CliPreview, CliProgram } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { Pill } from '../gas-city/shared/StatePill'
import { Notice } from '../openspec/parts'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field, TextInput } from '../ui/Field'
import { NO_DRAFT, RISKS, addressOf, isLongText, isNeeded, labelOf, missing, needsOf, opensTerminal, toRequest, type CliDraft, type CliPlace } from './form'
import { useCommandRun, useRefusal, type CommandQuestion } from './useCommandRun'

const VIEWS: Record<string, string> = {
  overview: 'Overview', agents: 'Agents', rigs: 'Rigs', convoys: 'Convoys', orders: 'Orders', formulas: 'Formulas', waits: 'Waits & loops',
  health: 'Health', mail: 'Mail', packs: 'Packs', chat: 'Chat', activity: 'Activity', contexts: 'Remote cities', computer: 'Computer', openspec: 'OpenSpec',
}
const inputClass = 'w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-1.5 text-sm text-(--color-fg)'
/** With more options than this, only the ones in use are open at first. */
const MANY_OPTIONS = 6

interface CommandFormProps {
  program: CliProgram
  command: CliCommand
  place: CliPlace
  rigs: readonly string[]
  onOpenView?: (view: string) => void
}

/** The arguments and options of one command, and the way to run it. */
export function CommandForm({ program, command, place, rigs, onOpenView }: CommandFormProps) {
  const id = useId()
  const { check, terminal, run, question, setQuestion, line, setLine } = useCommandRun(program, command)
  const [draft, setDraft] = useState<CliDraft>(NO_DRAFT)
  const [rig, setRig] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const isTerminal = opensTerminal(command, draft)
  const refusal = useRefusal(place)(command, draft)
  const start = (inTerminal = false) => {
    const reason = missing(command, draft, inTerminal || isTerminal)
    setProblem(reason)
    terminal.reset()
    if (!reason) check.mutate(toRequest(program, command, draft, { ...place, rig }, inTerminal))
  }
  const change = (kind: 'args' | 'flags', name: string, value: string) => {
    setLine(null)
    setDraft(now => ({ ...now, [kind]: { ...now[kind], [name]: value } }))
  }
  const options = command.flags.map(flag => (
    <OptionField key={flag.name} id={`${id}-${flag.name}`} flag={flag} isNeeded={isNeeded(command, `--${flag.name}`)} value={draft.flags[flag.name] ?? ''} onChange={value => change('flags', flag.name, value)} />
  ))
  const choices = command.needs.filter(group => group.length > 1)
  const view = command.view ? VIEWS[command.view] : undefined

  return (
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); start() }}>
      <p className="max-w-prose whitespace-pre-line text-(--color-fg-muted)">{command.description.split('\n\n')[0]}</p>
      {command.why && (isTerminal || command.mode === 'agent') && <Notice tone="info">{command.why}</Notice>}
      {view && onOpenView && (
        <p className="flex flex-wrap items-center gap-2 text-(--color-fg-muted)">BeadSpec+ also has a view for this, with more help.
          <Button size="sm" onClick={() => onOpenView(command.view!)}>Open {view}</Button>
        </p>
      )}
      {choices.length > 0 && <p className="text-(--color-fg-muted)">Needs {needsOf(choices).join(', and ')}.</p>}
      {command.args.map(argument => (
        <ArgumentField key={argument.name} id={`${id}-arg-${argument.name}`} argument={argument} isNeeded={isNeeded(command, argument.name)} value={draft.args[argument.name] ?? ''} onChange={value => change('args', argument.name, value)} />
      ))}
      {program === 'gc' && command.scope === 'project' && rigs.length > 0 && !command.flags.some(flag => flag.name === 'rig') && (
        <Field id={`${id}-rig`} label="Rig" helper="Only for commands that work on one rig">
          <select id={`${id}-rig`} className={inputClass} value={rig} onChange={event => { setLine(null); setRig(event.target.value) }}>
            <option value="">The whole city</option>
            {rigs.map(name => <option key={name}>{name}</option>)}
          </select>
        </Field>
      )}
      {options.length > 0 && (options.length <= MANY_OPTIONS ? <div className="space-y-3">{options}</div> : (
        <details open={command.needs.flat().some(name => name.startsWith('--'))} className="rounded-md border border-(--color-border)">
          <summary className="cursor-pointer px-3 py-2 font-medium">Options ({options.length})</summary>
          <div className="space-y-3 border-t border-(--color-border) p-3">{options}</div>
        </details>
      ))}
      <InstalledHelp program={program} command={command} address={addressOf(place)} />
      {problem && <p role="alert" className="text-(--color-danger-fg)">{problem}</p>}
      {check.error && <Notice tone="danger" role="alert">{errorMessage(check.error)}</Notice>}
      {refusal && <Notice tone="info">{refusal}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={refusal !== null} variant={command.risk === 'read' && command.mode === 'run' ? 'primary' : 'secondary'} loading={check.isPending}>
          {command.mode === 'agent' ? 'Show command' : isTerminal ? 'Open in terminal…' : command.risk === 'read' ? 'Run' : 'Review…'}
        </Button>
        {!isTerminal && command.mode === 'run' && <Button variant="ghost" disabled={check.isPending || refusal !== null} onClick={() => start(true)}>Open in terminal…</Button>}
      </div>
      {terminal.isSuccess && <p role="status">The command is open in your terminal.</p>}
      {terminal.error && <Notice tone="danger" role="alert">{errorMessage(terminal.error)}</Notice>}
      {line && (command.mode === 'agent' || terminal.isError) && <CopyCommand command={line} />}
      {question && (
        <Dialog.Root open onOpenChange={open => { if (!open && !terminal.isPending) setQuestion(null) }}>
          <Dialog.Content size="form">
            <Dialog.Header>{command.title}?</Dialog.Header>
            <Dialog.Body><QuestionText preview={question.preview} /></Dialog.Body>
            <Dialog.Footer>
              <Button disabled={terminal.isPending} onClick={() => setQuestion(null)}>Cancel</Button>
              <QuestionButton question={question} isOpening={terminal.isPending} onRun={() => void run(question)} onTerminal={() => terminal.mutate(question)} />
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Root>
      )}
    </form>
  )
}

/** What will run, where, and what to know before. */
export function QuestionText({ preview }: { preview: CliPreview }) {
  return (
    <div className="space-y-3 [overflow-wrap:anywhere]">
      <p className="flex flex-wrap items-center gap-2"><Pill tone={RISKS[preview.risk].tone}>{RISKS[preview.risk].label}</Pill>{RISKS[preview.risk].explains}</p>
      <CopyCommand command={preview.command} />
      <p>It runs in <code>{preview.folder}</code>{preview.host ? <> on <strong>{preview.host}</strong></> : ' on this computer'}, with your rights.</p>
      {preview.notes.map(note => <Notice key={note} tone="warning">{note}</Notice>)}
    </div>
  )
}

export function QuestionButton({ question: { preview }, isOpening, disabled, onRun, onTerminal }: { question: CommandQuestion; isOpening: boolean; disabled?: boolean; onRun: () => void; onTerminal: () => void }) {
  return preview.mode === 'terminal'
    ? <Button variant="primary" loading={isOpening} disabled={disabled} onClick={onTerminal}>Open terminal</Button>
    : <Button variant={preview.risk === 'destructive' ? 'danger' : 'primary'} disabled={disabled} onClick={onRun}>Run command</Button>
}

interface FieldProps { id: string; value: string; isNeeded?: boolean; onChange: (value: string) => void }

export function ArgumentField({ id, argument, isNeeded, value, onChange }: FieldProps & { argument: CliArgument }) {
  const label = `${labelOf(argument.name)}${argument.required || isNeeded ? '' : ' (optional)'}`
  const isLong = argument.many || isLongText(argument.name)
  return (
    <Field id={id} label={label} helper={argument.many && !isLongText(argument.name) ? 'One per line' : undefined}>
      {isLong
        ? <textarea id={id} rows={3} className={inputClass} value={value} onChange={event => onChange(event.target.value)} />
        : <TextInput id={id} type="text" autoComplete="off" spellCheck={false} value={value} onChange={event => onChange(event.target.value)} />}
    </Field>
  )
}

export function OptionField({ id, flag, isNeeded, value, onChange }: FieldProps & { flag: CliFlag }) {
  const label = `${labelOf(flag.name)}${isNeeded ? ' (needed)' : ''}`
  const risk = flag.risk && <Pill tone={RISKS[flag.risk].tone}>{RISKS[flag.risk].label}</Pill>
  if (flag.kind === 'switch') {
    const isOn = value === '' ? flag.default === 'true' : value === 'true'
    return (
      <div className="flex items-start gap-2">
        <input id={id} type="checkbox" className="mt-1" checked={isOn} onChange={event => onChange(event.target.checked ? 'true' : flag.default === 'true' ? 'false' : '')} />
        <div className="min-w-0">
          <label htmlFor={id} className="flex flex-wrap items-center gap-2 font-medium">{label} <code className="font-mono text-xs font-normal text-(--color-fg-muted)">--{flag.name}</code>{risk}</label>
          <p className="text-xs text-(--color-fg-muted)">{flag.help}</p>
        </div>
      </div>
    )
  }
  const helper = `--${flag.name}: ${flag.help}${flag.many && !isLongText(flag.name) ? '. One per line.' : ''}`
  return (
    <div className="space-y-1">
      <Field id={id} label={label} helper={helper}>
        {flag.choices.length > 0 ? (
          <select id={id} className={inputClass} value={value} onChange={event => onChange(event.target.value)}>
            <option value="">{flag.default ? `Default (${flag.default})` : 'Not set'}</option>
            {flag.choices.map(choice => <option key={choice}>{choice}</option>)}
          </select>
        ) : flag.many || isLongText(flag.name)
          ? <textarea id={id} rows={2} className={inputClass} value={value} onChange={event => onChange(event.target.value)} />
          : <TextInput id={id} type="text" inputMode={flag.kind === 'number' ? 'decimal' : undefined} placeholder={flag.default ?? undefined} autoComplete="off" spellCheck={false} value={value} onChange={event => onChange(event.target.value)} />}
      </Field>
      {risk}
    </div>
  )
}

/** The complete text of the list, or of the program that is installed. */
function InstalledHelp({ program, command, address }: { program: CliProgram; command: CliCommand; address: string | null }) {
  const [open, setOpen] = useState(false)
  const help = useQuery({
    queryKey: ['cli-help', program, address, command.path], enabled: open, retry: false, staleTime: 5 * 60_000, refetchOnWindowFocus: false,
    queryFn: () => unwrap(commands.readCliHelp(program, command.path, address)),
  })
  return (
    <details onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-(--color-fg-muted)">Complete help</summary>
      {help.isError && <Notice tone="danger" role="alert" className="mt-2">{errorMessage(help.error)}</Notice>}
      {help.isFetching && <p role="status" className="mt-2">Reading the help…</p>}
      {help.data && <pre className="mt-2 select-text whitespace-pre-wrap rounded-md bg-(--color-bg) p-3 font-mono text-xs [overflow-wrap:anywhere]">{help.data.help}</pre>}
    </details>
  )
}
