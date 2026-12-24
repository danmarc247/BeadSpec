import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { CliArgument, CliCommand, CliFlag, CliPreview, CliProgram } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { useCliRuns } from '../../stores/cliRuns'
import { CopyCommand } from '../gas-city/shared/CopyCommand'
import { Pill } from '../gas-city/shared/StatePill'
import { Notice } from '../openspec/parts'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field, TextInput } from '../ui/Field'
import { NO_DRAFT, RISKS, isLongText, labelOf, missing, toRequest, type CliDraft, type CliPlace } from './form'

const VIEWS: Record<string, string> = {
  overview: 'Overview', agents: 'Agents', rigs: 'Rigs', convoys: 'Convoys', orders: 'Orders', formulas: 'Formulas', waits: 'Waits & loops',
  health: 'Health', mail: 'Mail', packs: 'Packs', chat: 'Chat', activity: 'Activity', contexts: 'Remote cities', openspec: 'OpenSpec',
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
  const queryClient = useQueryClient()
  const { add, end } = useCliRuns.getState()
  const [draft, setDraft] = useState<CliDraft>(NO_DRAFT)
  const [rig, setRig] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [question, setQuestion] = useState<CliPreview | null>(null)
  const [line, setLine] = useState<string | null>(null)
  const request = () => toRequest(program, command, draft, { ...place, rig })
  const inUse = command.flags.filter(flag => draft.flags[flag.name] && draft.flags[flag.name] !== 'false')
  const isTerminal = inUse.some(flag => flag.mode === 'terminal') || (command.mode === 'terminal' && !inUse.some(flag => flag.mode === 'run'))

  const run = async (preview: CliPreview) => {
    setQuestion(null)
    add({ token: preview.token, name: `${program} ${command.path.join(' ')}`, line: preview.command, state: 'running' })
    try {
      const outcome = await unwrap(commands.runCliCommand(request(), preview.token))
      end(preview.token, { state: 'ended', outcome })
    } catch (error) {
      end(preview.token, { state: 'failed', error: errorMessage(error) })
    }
    // Any part of the app can show what the command has changed, also when it failed halfway.
    if (preview.risk !== 'read') void queryClient.invalidateQueries()
  }
  const look = useMutation({
    mutationFn: () => unwrap(commands.previewCliCommand(request())),
    onSuccess: preview => {
      setLine(preview.command)
      if (command.mode === 'agent') return
      if (preview.mode === 'terminal' || preview.asks) setQuestion(preview)
      else void run(preview)
    },
  })
  const openTerminal = useMutation({
    mutationFn: (token: string) => unwrap(commands.openCliInTerminal(request(), token)),
    onSettled: () => setQuestion(null),
  })
  const start = () => {
    const reason = missing(command, draft)
    setProblem(reason)
    openTerminal.reset()
    if (!reason) look.mutate()
  }
  const change = (kind: 'args' | 'flags', name: string, value: string) => {
    setLine(null)
    setDraft(now => ({ ...now, [kind]: { ...now[kind], [name]: value } }))
  }
  const options = command.flags.map(flag => (
    <Option key={flag.name} id={`${id}-${flag.name}`} flag={flag} value={draft.flags[flag.name] ?? ''} onChange={value => change('flags', flag.name, value)} />
  ))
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
      {command.args.map(argument => (
        <ArgumentField key={argument.name} id={`${id}-arg-${argument.name}`} argument={argument} value={draft.args[argument.name] ?? ''} onChange={value => change('args', argument.name, value)} />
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
        <details className="rounded-md border border-(--color-border)">
          <summary className="cursor-pointer px-3 py-2 font-medium">Options ({options.length})</summary>
          <div className="space-y-3 border-t border-(--color-border) p-3">{options}</div>
        </details>
      ))}
      <InstalledHelp program={program} command={command} address={place.context ? null : place.cityPath ?? place.projectPath} />
      {problem && <p role="alert" className="text-(--color-danger-fg)">{problem}</p>}
      {look.error && <Notice tone="danger" role="alert">{errorMessage(look.error)}</Notice>}
      <Button type="submit" variant={command.risk === 'read' && command.mode === 'run' ? 'primary' : 'secondary'} loading={look.isPending}>
        {command.mode === 'agent' ? 'Show command' : isTerminal ? 'Open in terminal…' : command.risk === 'read' ? 'Run' : 'Review…'}
      </Button>
      {openTerminal.isSuccess && <p role="status">The command is open in your terminal.</p>}
      {openTerminal.error && <Notice tone="danger" role="alert">{errorMessage(openTerminal.error)}</Notice>}
      {line && (command.mode === 'agent' || openTerminal.isError) && <CopyCommand command={line} />}
      {question && (
        <Dialog.Root open onOpenChange={open => { if (!open && !openTerminal.isPending) setQuestion(null) }}>
          <Dialog.Content size="form">
            <Dialog.Header>{command.title}?</Dialog.Header>
            <Dialog.Body className="space-y-3 [overflow-wrap:anywhere]">
              <p className="flex flex-wrap items-center gap-2"><Pill tone={RISKS[question.risk].tone}>{RISKS[question.risk].label}</Pill>{RISKS[question.risk].explains}</p>
              <CopyCommand command={question.command} />
              <p>It runs in <code>{question.folder}</code>{question.host ? <> on <strong>{question.host}</strong></> : ' on this computer'}, with your rights.</p>
              {question.notes.map(note => <Notice key={note} tone="warning">{note}</Notice>)}
            </Dialog.Body>
            <Dialog.Footer>
              <Button disabled={openTerminal.isPending} onClick={() => setQuestion(null)}>Cancel</Button>
              {question.mode === 'terminal'
                ? <Button variant="primary" loading={openTerminal.isPending} onClick={() => openTerminal.mutate(question.token)}>Open terminal</Button>
                : <Button variant={question.risk === 'destructive' ? 'danger' : 'primary'} onClick={() => void run(question)}>Run command</Button>}
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Root>
      )}
    </form>
  )
}

interface FieldProps { id: string; value: string; onChange: (value: string) => void }

function ArgumentField({ id, argument, value, onChange }: FieldProps & { argument: CliArgument }) {
  const label = `${labelOf(argument.name)}${argument.required ? '' : ' (optional)'}`
  const isLong = argument.many || isLongText(argument.name)
  return (
    <Field id={id} label={label} helper={argument.many && !isLongText(argument.name) ? 'One per line' : undefined}>
      {isLong
        ? <textarea id={id} rows={3} className={inputClass} value={value} onChange={event => onChange(event.target.value)} />
        : <TextInput id={id} type="text" autoComplete="off" spellCheck={false} value={value} onChange={event => onChange(event.target.value)} />}
    </Field>
  )
}

function Option({ id, flag, value, onChange }: FieldProps & { flag: CliFlag }) {
  const risk = flag.risk && <Pill tone={RISKS[flag.risk].tone}>{RISKS[flag.risk].label}</Pill>
  if (flag.kind === 'switch') {
    const isOn = value === '' ? flag.default === 'true' : value === 'true'
    return (
      <div className="flex items-start gap-2">
        <input id={id} type="checkbox" className="mt-1" checked={isOn} onChange={event => onChange(event.target.checked ? 'true' : flag.default === 'true' ? 'false' : '')} />
        <div className="min-w-0">
          <label htmlFor={id} className="flex flex-wrap items-center gap-2 font-medium">{labelOf(flag.name)} <code className="font-mono text-xs font-normal text-(--color-fg-muted)">--{flag.name}</code>{risk}</label>
          <p className="text-xs text-(--color-fg-muted)">{flag.help}</p>
        </div>
      </div>
    )
  }
  const helper = `--${flag.name}: ${flag.help}${flag.many && !isLongText(flag.name) ? '. One per line.' : ''}`
  return (
    <div className="space-y-1">
      <Field id={id} label={labelOf(flag.name)} helper={helper}>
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
