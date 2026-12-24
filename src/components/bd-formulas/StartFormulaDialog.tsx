import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { FormulaPreview, FormulaVariable, StartedFormula } from '../../bindings'
import { useOpenTask } from '../../hooks/useOpenTask'
import { errorMessage } from '../../lib/errorMessage'
import { plural } from '../../lib/progress/words'
import { Notice } from '../openspec/parts'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field, TextInput } from '../ui/Field'
import { optionsOf, valueNotes } from './formulaForm'
import { useStartFormula } from './useStartFormula'

const SELECT = 'h-(--control-h) w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-1.5 text-sm text-(--color-fg) aria-invalid:border-(--color-danger)'

interface Props { project: string; name: string; onClose: () => void }

/** Asks for the values of a formula, shows what it would create, and creates it. */
export function StartFormulaDialog({ project, name, onClose }: Props) {
  const id = useId()
  const formula = useStartFormula(project, name)
  const { form, variables, values, problems, complete, plan, previewError, starting, started, failure } = formula
  // An empty field gets its message after the user left it or tried to start.
  const [visited, setVisited] = useState<ReadonlySet<string>>(new Set())
  const fields = useRef<HTMLFieldSetElement>(null)

  // The form is not there yet when the dialog places the focus.
  const loaded = form.data !== undefined
  useEffect(() => { if (loaded) fields.current?.querySelector<HTMLElement>('input, select')?.focus() }, [loaded])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (complete) return void formula.start()
    setVisited(new Set(Object.keys(problems)))
    const first = variables.find(variable => problems[variable.name])
    if (first) document.getElementById(`${id}-${first.name}`)?.focus()
  }

  if (started) return <Started name={name} started={started} onClose={onClose} />

  const missing = variables.filter(variable => problems[variable.name]).map(variable => variable.name)
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !starting) onClose() }}>
      <Dialog.Content size="wide" aria-describedby={undefined}>
        <Dialog.Header className="break-words">Start {name}</Dialog.Header>
        <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={submit}>
          <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm text-(--color-fg-muted)">
            {failure && (
              <Notice tone="danger" role="alert">
                {failure.mayExist
                  ? `No answer came back (${failure.message}). The issues may have been created. Look for them before you try again. Your values are kept.`
                  : `Not started: ${failure.message.replace(/\.$/, '')}. Your values are kept.`}
              </Notice>
            )}
            {form.isPending && <p role="status">Reading the formula…</p>}
            {form.error && (
              <Notice tone="danger" role="alert" action={<Button size="sm" onClick={() => void form.refetch()}>Try again</Button>}>
                The formula cannot be read: {errorMessage(form.error)}
              </Notice>
            )}
            {form.data?.description && <p className="whitespace-pre-line break-words">{form.data.description}</p>}
            {form.data?.temporary && (
              <Notice>The formula recommends temporary issues (bd mol wisp). Here it creates permanent ones.</Notice>
            )}
            {variables.length > 0 && (
              <fieldset ref={fields} disabled={starting} className="grid min-w-0 gap-4">
                <legend className="sr-only">Values</legend>
                {variables.map(variable => (
                  <ValueField
                    key={variable.name}
                    id={`${id}-${variable.name}`}
                    variable={variable}
                    value={values[variable.name]}
                    problem={values[variable.name] !== '' || visited.has(variable.name) ? problems[variable.name] : undefined}
                    onChange={value => formula.edit(variable.name, value)}
                    onLeave={() => setVisited(old => new Set(old).add(variable.name))}
                  />
                ))}
              </fieldset>
            )}
            {loaded && (
              <section aria-label="Preview" className="rounded-md border border-(--color-border) bg-(--color-bg) px-3 py-2.5">
                {!complete ? (
                  <p role="status">The preview still needs these values: {missing.join(', ')}</p>
                ) : previewError ? (
                  <div role="alert" className="flex items-start gap-3">
                    <p className="min-w-0 flex-1 whitespace-pre-line break-words text-(--color-danger-fg)">This cannot be started: {errorMessage(previewError)}</p>
                    <Button size="sm" onClick={formula.retryPreview}>Check again</Button>
                  </div>
                ) : !plan ? (
                  <p role="status">Checking…</p>
                ) : <Plan plan={plan} />}
              </section>
            )}
          </div>
          <Dialog.Footer>
            <Button disabled={starting} onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" loading={starting} disabled={!loaded || (complete && !plan)}>
              {plan && plan.issues.length > 0 ? `Create ${plural(plan.issues.length, 'issue')}` : 'Create issues'}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog.Root>
  )
}

interface ValueFieldProps {
  id: string
  variable: FormulaVariable
  value: string
  problem: string | undefined
  onChange: (value: string) => void
  onLeave: () => void
}

function ValueField({ id, variable, value, problem, onChange, onLeave }: ValueFieldProps) {
  const { name, description, required } = variable
  const options = optionsOf(variable)
  const notes = valueNotes(variable, value)
  const about = [description && `${id}-about`, problem ? `${id}-error` : notes && `${id}-helper`].filter(Boolean).join(' ') || undefined
  const shared = { id, value, 'aria-describedby': about, 'aria-required': required, onBlur: onLeave }
  return (
    <Field id={id} label={required ? `${name} (required)` : name} helper={notes || undefined} error={problem}>
      {description && <p id={`${id}-about`} className="text-xs break-words text-(--color-fg-muted)">{description}</p>}
      {options ? (
        <select {...shared} className={SELECT} aria-invalid={problem ? true : undefined} onChange={event => onChange(event.target.value)}>
          {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : (
        <TextInput
          {...shared} invalid={problem !== undefined} autoComplete="off" spellCheck={variable.kind === 'text' && !variable.pattern}
          inputMode={variable.kind === 'number' ? 'numeric' : undefined} onChange={event => onChange(event.target.value)}
        />
      )}
    </Field>
  )
}

function Plan({ plan }: { plan: FormulaPreview }) {
  if (plan.output !== null) {
    return <pre className="max-h-64 overflow-auto font-mono text-xs whitespace-pre-wrap">{plan.output}</pre>
  }
  return (
    <>
      <p role="status" className="font-medium text-(--color-fg)">Creates {plural(plan.issues.length, 'issue')}</p>
      <ul className="mt-1.5 space-y-1">
        {plan.issues.map((issue, index) => (
          // The list is replaced as a whole. Two steps may have the same title.
          <li key={index} className="break-words" style={{ paddingLeft: `${Math.min(issue.depth, 6) * 1.25}rem` }}>{issue.title}</li>
        ))}
      </ul>
    </>
  )
}

function Started({ name, started, onClose }: { name: string; started: StartedFormula; onClose: () => void }) {
  const { openTask } = useOpenTask()
  const openButton = useRef<HTMLButtonElement>(null)
  useEffect(() => openButton.current?.focus(), [])
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <Dialog.Content size="confirm" aria-describedby={undefined}>
        <Dialog.Header className="break-words">{name} was started</Dialog.Header>
        <div className="space-y-3 px-5 py-4 text-sm text-(--color-fg-muted)">
          <p>{plural(started.issues, 'issue')} created. {started.id} holds them together.</p>
          {started.label_problem !== null && (
            <Notice tone="warning" role="alert">
              The labels of this workspace could not be added ({started.label_problem}). Workspace scope hides these issues until you turn it off.
            </Notice>
          )}
        </div>
        <Dialog.Footer>
          <Button onClick={onClose}>Done</Button>
          <Button ref={openButton} variant="primary" onClick={() => { onClose(); openTask(started.id, { pin: true }) }}>Open it</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
