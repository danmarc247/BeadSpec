import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ActionDefinition, ActionSettings } from '../../bindings'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import {
  draftProblem, hookLabel, HOOKS, isOwnHook, movedUp, suggestActionId, withAction, withoutAction, type ActionDraft,
} from '../../lib/openspec/lifecycle'
import { Button } from '../ui/Button'
import { Field, TextInput } from '../ui/Field'
import { Skeleton } from '../ui/Skeleton'
import { ActionText, ModeChip } from './LifecycleActions'
import { Chip, Notice } from './parts'
import { SaveProblems, usePlanningSave } from './planning/saving'

const CONTROL = 'w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-2 text-sm text-(--color-fg)'
const NEW: ActionDraft = { id: '', title: '', description: '', instructions: '', triggers: [{ hook: 'change.archive.completed', mode: 'suggest' }] }

/** The actions of the project, with a form, and those of its presets. */
export function Lifecycle({ project, onBusy }: { project: string; onBusy: (busy: boolean) => void }) {
  const { data, error, refetch } = useQuery({
    queryKey: ['openspec-lifecycle', project], queryFn: () => unwrap(commands.readLifecycle(project)), retry: false,
  })
  const saving = usePlanningSave(project)
  const [draft, setDraft] = useState<ActionDraft | null>(null)
  const [wanted, setWanted] = useState<ActionSettings | null>(null)

  const save = async (next: ActionSettings, acceptWarnings = false) => {
    if (!data || saving.isSaving) return
    setWanted(next)
    onBusy(true)
    if (await saving.save(() => commands.saveLifecycle(project, next, data.hash, acceptWarnings))) setDraft(null)
    onBusy(false)
  }
  const isSaving = saving.isSaving
  const failure = (
    <>
      {saving.hasConflict && <Notice tone="warning" role="alert">The project configuration was changed in the meantime, so nothing was saved. The actions are up to date now. Save again.</Notice>}
      <SaveProblems {...saving} onAccept={() => { if (wanted) void save(wanted, true) }} />
    </>
  )

  if (error) return <Notice tone="danger" role="alert" action={<Button size="xs" onClick={() => void refetch()}>Try again</Button>}>{errorMessage(error)}</Notice>
  if (!data) return <Skeleton className="h-24 w-full" />
  const { own } = data
  if (draft) {
    return (
      <ActionForm
        first={draft} isNew={draft.id === ''} saving={isSaving} failure={failure} onCancel={() => { setDraft(null); saving.reset() }}
        onSave={action => void save(withAction(own, action.id ? action : { ...action, id: suggestActionId(action.title, own.actions.map(({ id }) => id)) }))}
        onDelete={() => void save(withoutAction(own, draft.id))}
      />
    )
  }

  const byId = new Map(own.actions.map(action => [action.id, action]))
  const hooks = [...new Set([...HOOKS.map(([hook]) => hook), ...own.triggers.map(({ hook }) => hook)])]
    .map(hook => ({ hook, triggers: own.triggers.filter(trigger => trigger.hook === hook) })).filter(({ triggers }) => triggers.length > 0)
  const unused = own.actions.filter(({ id }) => !own.triggers.some(({ action }) => action === id))
  const edit = (action: ActionDefinition) => setDraft({ ...action, title: action.title || action.id, triggers: own.triggers.filter(trigger => trigger.action === action.id) })

  return (
    <div className="space-y-4">
      <p>An action is an instruction that a coding agent follows at a step of a change, for example running the tests before a change is archived. OpenSpec and BeadSpec+ do not run actions. An agent with the OpenSpec skills does.</p>
      {data.problem && <Notice tone="danger" role="alert"><p className="font-medium">OpenSpec cannot use the actions.</p><p className="mt-1 whitespace-pre-wrap">{data.problem}</p></Notice>}
      {failure}
      {hooks.length === 0 && unused.length === 0 && <p className="text-(--color-fg)">This project defines no actions.</p>}
      {hooks.map(({ hook, triggers }) => (
        <ActionList key={hook} title={hookLabel(hook)}>
          {triggers.map(({ action: id, mode }, at) => {
            const action = byId.get(id)
            const title = action?.title || id
            return (
              <li key={id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-2">
                <div className="min-w-0 flex-1 basis-56 space-y-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-(--color-fg)">{title}<ModeChip mode={mode} /></p>
                  {action && <ActionText action={action} />}
                </div>
                {at > 0 && <Button size="xs" variant="ghost" disabled={isSaving} aria-label={`Move ${title} up`} onClick={() => void save(movedUp(own, hook, id))}>Move up</Button>}
                {action && <Button size="xs" disabled={isSaving} aria-label={`Edit ${title}`} onClick={() => edit(action)}>Edit</Button>}
              </li>
            )
          })}
        </ActionList>
      ))}
      {unused.length > 0 && (
        <ActionList title="At no step">
          {unused.map(action => (
            <li key={action.id} className="flex items-start gap-3 px-3 py-2">
              <p className="min-w-0 flex-1 font-medium text-(--color-fg)">{action.title || action.id}</p>
              <Button size="xs" disabled={isSaving} aria-label={`Edit ${action.title || action.id}`} onClick={() => edit(action)}>Edit</Button>
            </li>
          ))}
        </ActionList>
      )}
      <Button size="sm" variant="primary" disabled={isSaving} onClick={() => setDraft(NEW)}>Add action…</Button>
      {data.presets.map(({ preset, hooks: steps, problem }) => (
        <ActionList key={preset} title={`From the preset “${preset}”`}>
          {problem && <li className="px-3 py-2 whitespace-pre-wrap text-(--color-danger-fg)">{problem}</li>}
          {steps.flatMap(({ hook, actions }) => actions.map(action => (
            <li key={`${hook} ${action.id}`} className="space-y-1 px-3 py-2">
              <p className="flex flex-wrap items-center gap-2 font-medium text-(--color-fg)">{action.title}<Chip>{hookLabel(hook)}</Chip><ModeChip mode={action.mode} /></p>
              <ActionText action={action} />
            </li>
          )))}
        </ActionList>
      ))}
    </div>
  )
}

function ActionList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-sm font-semibold text-(--color-fg)">{title}</h3>
      <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">{children}</ul>
    </section>
  )
}

interface ActionFormProps {
  first: ActionDraft
  isNew: boolean
  saving: boolean
  failure: ReactNode
  onSave: (action: ActionDraft) => void
  onDelete: () => void
  onCancel: () => void
}

function ActionForm({ first, isNew, saving, failure, onSave, onDelete, onCancel }: ActionFormProps) {
  const id = useId()
  const [draft, setDraft] = useState(first)
  const [problem, setProblem] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const change = (values: Partial<ActionDraft>) => { setProblem(null); setDraft({ ...draft, ...values }) }
  const changeTrigger = (at: number, values: Partial<ActionDraft['triggers'][number]>) =>
    change({ triggers: draft.triggers.map((trigger, i) => (i === at ? { ...trigger, ...values } : trigger)) })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const wrong = draftProblem(draft)
    setProblem(wrong)
    if (!wrong) onSave(draft)
  }
  return (
    <form aria-label={isNew ? 'New action' : 'Edit action'} className="space-y-4" onSubmit={submit}>
      <Field id={`${id}-title`} label="Title">
        <TextInput id={`${id}-title`} value={draft.title} onChange={event => change({ title: event.target.value })} placeholder="Run the tests" autoComplete="off" />
      </Field>
      <Field id={`${id}-description`} label="Description (optional)" helper="The agent shows it when it asks whether to run the action.">
        <TextInput id={`${id}-description`} value={draft.description} onChange={event => change({ description: event.target.value })} autoComplete="off" />
      </Field>
      <Field id={`${id}-instructions`} label="Instructions for the agent">
        <textarea id={`${id}-instructions`} rows={5} value={draft.instructions} onChange={event => change({ instructions: event.target.value })} className={CONTROL} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-(--color-fg)">When</legend>
        {draft.triggers.map(({ hook, mode }, at) => (
          <div key={at} className="space-y-2 rounded-md border border-(--color-border) p-2">
            <select aria-label="Step" value={isOwnHook(hook) ? 'custom.' : hook} onChange={event => changeTrigger(at, { hook: event.target.value })} className={CONTROL}>
              {HOOKS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              <option value="custom.">At an own step</option>
            </select>
            {isOwnHook(hook) && (
              <Field id={`${id}-own-${at}`} label="Name of the step" helper="Your own instructions tell the agent when this step is reached, for example security-review.">
                <TextInput id={`${id}-own-${at}`} value={hook.slice('custom.'.length)} onChange={event => changeTrigger(at, { hook: `custom.${event.target.value.trim()}` })} spellCheck={false} autoComplete="off" />
              </Field>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="How" value={mode} onChange={event => changeTrigger(at, { mode: event.target.value })} className={`${CONTROL} min-w-0 flex-1 basis-48`}>
                <option value="suggest">The agent asks first</option>
                <option value="auto">The agent runs it without asking</option>
              </select>
              <Button size="xs" variant="ghost" onClick={() => change({ triggers: draft.triggers.filter((_, i) => i !== at) })}>Remove</Button>
            </div>
          </div>
        ))}
        <Button size="xs" onClick={() => change({ triggers: [...draft.triggers, { hook: HOOKS.find(([hook]) => !draft.triggers.some(other => other.hook === hook))?.[0] ?? 'custom.', mode: 'suggest' }] })}>Add a step</Button>
      </fieldset>
      {problem ? <Notice tone="danger" role="alert">{problem}</Notice> : failure}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="primary" loading={saving}>Save action</Button>
        <Button size="sm" disabled={saving} onClick={onCancel}>Cancel</Button>
        {!isNew && (deleting
          ? <Button size="sm" variant="danger" disabled={saving} className="ml-auto" onClick={onDelete}>Delete it for good</Button>
          : <Button size="sm" variant="ghost" disabled={saving} className="ml-auto" onClick={() => setDeleting(true)}>Delete…</Button>)}
      </div>
    </form>
  )
}
