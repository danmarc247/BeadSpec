import { useId, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ParameterKind, SearchResult } from '../../bindings'
import { useActiveProject } from '../../hooks/useProject'
import { useToolActions } from '../../hooks/useToolActions'
import { commands, unwrap } from '../../ipc'
import { toolAction } from '../../lib/actions/toolActions'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { statusLabel } from '../../lib/status'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useToolActionDialog, type ToolActionDialogRequest } from '../../stores/toolActionDialog'
import { TextBox } from '../needs-you/TextBox'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field, TextInput } from '../ui/Field'
import { useToastStore } from '../../stores/toasts'

type Step<S extends ToolActionDialogRequest['step']> = Extract<ToolActionDialogRequest, { step: S }>

/** The form of an action that needs values, and the question before one that cannot simply be undone. */
export function ToolActionDialog() {
  const request = useToolActionDialog(state => state.request)
  const active = useActiveProject()
  // What was not confirmed yet must not follow the user into another project.
  if (!request || request.project.path !== active) return null
  return request.step === 'form'
    ? <FormDialog key={request.action} request={request} />
    : <QuestionDialog key={request.question.token} request={request} />
}

interface ShellProps {
  title: string
  busy?: boolean
  focus: { current: HTMLElement | null }
  footer: ReactNode
  children: ReactNode
}

function Shell({ title, busy = false, focus, footer, children }: ShellProps) {
  const { close } = useToolActionDialog.getState()
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !busy) close() }}>
      <Dialog.Content
        data-tour="tool-action"
        aria-describedby={undefined}
        onOpenAutoFocus={event => { event.preventDefault(); focus.current?.focus() }}
      >
        <Dialog.Header>{title}</Dialog.Header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm text-(--color-fg-muted)">{children}</div>
        <Dialog.Footer>{footer}</Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}

function FormDialog({ request }: { request: Step<'form'> }) {
  const { project, action, issues } = request
  const info = toolAction(action)
  const audience = useModuleSettingsStore(state => state.role)
  const { run } = useToolActions()
  const [values, setValues] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const content = useRef<HTMLDivElement>(null)
  const firstField = { get current() { return content.current?.querySelector<HTMLElement>('input, textarea') ?? null } }
  const { close } = useToolActionDialog.getState()
  const isComplete = info.parameters.every(({ name }) => values[name]?.trim())

  const start = async () => {
    if (!isComplete || busy) return
    setBusy(true)
    setError(null)
    const problem = await run(project, { action, issues: issues.map(({ id }) => id), values })
    setBusy(false)
    setError(problem)
    // The answer can be a question, which is in the dialog by now.
    if (!problem && useToolActionDialog.getState().request === request) close()
  }

  const subject = issues[0]
  return (
    <Shell
      title={subject ? `${subject.id}: ${info.label[audience].replace(/…$/, '')}` : info.label[audience].replace(/…$/, '')}
      busy={busy}
      focus={firstField}
      footer={(
        <>
          <Button disabled={busy} onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!isComplete || busy} onClick={() => void start()}>{busy ? 'Working…' : info.question.confirm}</Button>
        </>
      )}
    >
      <div ref={content}>
        {subject && <p className="truncate text-(--color-fg)" title={subject.title}>{subject.title}</p>}
        <p className={cn(subject && 'mt-1', 'mb-4')}>{info.help[audience]}</p>
        <div className="space-y-3">
          {info.parameters.map(({ name, kind, label }) => (
            <Value
              key={name}
              kind={kind} label={label} value={values[name] ?? ''} busy={busy} project={project.path} not={subject?.id ?? ''} confirm={info.question.confirm}
              onChange={value => { setError(null); setValues(current => ({ ...current, [name]: value })) }}
              onSend={() => void start()}
            />
          ))}
        </div>
        {error && <p role="alert" className="mt-3 break-words text-(--color-danger-fg)">{error}</p>}
      </div>
    </Shell>
  )
}

interface ValueProps {
  kind: ParameterKind
  label: string
  value: string
  busy: boolean
  project: string
  /** The issue that cannot be chosen. */
  not: string
  confirm: string
  onChange: (value: string) => void
  onSend: () => void
}

function Value({ kind, ...props }: ValueProps) {
  switch (kind) {
    case 'issue': return <IssueField {...props} />
    case 'text': return <SingleLineField label={props.label} value={props.value} busy={props.busy} onChange={props.onChange} onSend={props.onSend} />
    case 'long_text': return <TextBox label={props.label} value={props.value} readOnly={props.busy} onChange={props.onChange} onSend={props.onSend} sends={props.confirm} />
  }
}

function SingleLineField({ label, value, busy, onChange, onSend }: Pick<ValueProps, 'label' | 'value' | 'busy' | 'onChange' | 'onSend'>) {
  const id = useId()
  return (
    <Field id={id} label={label}>
      <TextInput
        id={id}
        autoComplete="off"
        value={value}
        readOnly={busy}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            onSend()
          }
        }}
      />
    </Field>
  )
}

/** Search for an issue by ID or title. Enter chooses, and a second Enter confirms the form. */
function IssueField({ label, value, busy, project, not, onChange, onSend }: Omit<ValueProps, 'kind'>) {
  const id = useId()
  const [text, setText] = useState('')
  const [at, setAt] = useState(0)
  const { data = [], error, isFetching } = useQuery<SearchResult[]>({
    queryKey: ['search', project, text.trim()],
    queryFn: () => unwrap(commands.searchTasks(project, text.trim())),
    enabled: text.trim().length > 0 && !value,
    staleTime: 5_000,
    placeholderData: previous => previous,
  })
  const found = text.trim() && !value ? data.filter(issue => issue.id !== not) : []
  const current = Math.min(at, found.length - 1)

  const choose = (issue: SearchResult) => {
    setText(`${issue.id} · ${issue.title}`)
    onChange(issue.id)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (found.length > 0) setAt((current + (event.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (value) onSend()
      else if (found[current]) choose(found[current])
    }
  }

  return (
    <Field id={id} label={label} helper="Type a part of the title, or an ID." error={error ? errorMessage(error) : undefined}>
      <TextInput
        id={id} role="combobox" aria-expanded={found.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={found.length > 0 ? `${id}-${current}` : undefined} aria-describedby={`${id}-helper`}
        autoComplete="off" value={text} readOnly={busy}
        onChange={event => { setText(event.target.value); setAt(0); if (value) onChange('') }}
        onKeyDown={onKeyDown}
      />
      {/* The field keeps the focus, so the keys for this list are on the field. */}
      <ul id={`${id}-list`} role="listbox" aria-label={label} className={cn('max-h-52 overflow-y-auto rounded-md border border-(--color-border)', found.length === 0 && 'hidden')}>
        {found.map((issue, i) => (
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <li
            key={issue.id} id={`${id}-${i}`} role="option" aria-selected={i === current} tabIndex={-1}
            ref={i === current ? scrollIntoView : undefined}
            onMouseDown={event => event.preventDefault()} onClick={() => choose(issue)} onMouseEnter={() => setAt(i)}
            className={cn('flex cursor-default items-baseline gap-2 px-3 py-1.5', i === current && 'bg-(--color-surface-active)')}
          >
            <span className="shrink-0 font-mono text-xs text-(--color-fg-subtle)">{issue.id}</span>
            <span className="min-w-0 flex-1 truncate text-(--color-fg)">{issue.title}</span>
            <span className="shrink-0 text-xs">{statusLabel(issue.status)}</span>
          </li>
        ))}
      </ul>
      {text.trim() && !value && found.length === 0 && !isFetching && !error && <p role="status" className="text-xs">No other issue matches.</p>}
    </Field>
  )
}

const scrollIntoView: Ref<HTMLLIElement> = item => item?.scrollIntoView({ block: 'nearest' })

/** Rows to render; the rest is counted. */
const MAX_ROWS = 50

function QuestionDialog({ request }: { request: Step<'question'> }) {
  const { project, question, run: next } = request
  const { run, undo } = useToolActions()
  const cancel = useRef<HTMLButtonElement>(null)
  const { close } = useToolActionDialog.getState()

  const start = async () => {
    close()
    if ('undo' in next) return void undo(project, next.undo, question.token)
    const error = await run(project, next.action, question.token)
    if (error) useToastStore.getState().add({ message: error, duration: 10_000 })
  }

  return (
    <Shell
      title={question.title}
      focus={cancel}
      footer={(
        <>
          <Button ref={cancel} onClick={close}>Cancel</Button>
          <Button variant={question.has_undo ? 'primary' : 'danger'} onClick={() => void start()}>{question.confirm}</Button>
        </>
      )}
    >
      {question.issues.length > 0 && (
        <>
          {/* Without a tab stop the keyboard could not scroll it. */}
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <ul className="max-h-56 divide-y divide-(--color-border) overflow-y-auto rounded-md border border-(--color-border)" tabIndex={0} aria-label="Issues">
            {question.issues.slice(0, MAX_ROWS).map(([id, title]) => (
              <li key={id} className="flex items-baseline gap-2 px-3 py-1.5">
                <span className="shrink-0 font-mono text-xs text-(--color-fg-subtle)">{id}</span>
                <span className="min-w-0 flex-1 truncate text-(--color-fg)" title={title}>{title}</span>
              </li>
            ))}
          </ul>
          {question.issues.length > MAX_ROWS && <p className="mt-1.5 text-xs">and {(question.issues.length - MAX_ROWS).toLocaleString()} more</p>}
        </>
      )}
      <div className="mt-3 space-y-1.5">{question.details.map(detail => <p key={detail}>{detail}</p>)}</div>
      {question.command && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer">Show command</summary>
          <code className="mt-1.5 block max-h-32 overflow-y-auto rounded-md bg-(--color-bg) px-3 py-2 break-all text-(--color-fg)">{question.command}</code>
        </details>
      )}
    </Shell>
  )
}
