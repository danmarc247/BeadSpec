import { useId, useState, type ReactNode } from 'react'
import { closeConvoyRequest, useCityDispatch, type ConvoyRequest } from '../../../stores/cityDispatch'
import { errorMessage } from '../../../lib/errorMessage'
import { projectBaseName } from '../../../lib/projectPath'
import { CommandDialog } from '../../cli/CommandAction'
import { TaskPickerModal } from '../../task-detail/TaskPickerModal'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, TextInput } from '../../ui/Field'
import { Icon } from '../../ui/Icon'
import { selectClass } from '../formulas/useCityFormulas'
import { useProjectCity } from '../useGasCity'
import { convoyPreset, NEW_CONVOY, type ConvoyDraft } from './convoyDraft'

/** Groups issues in a convoy without sending them to an agent. */
export function CreateConvoyDialog() {
  const request = useCityDispatch(state => state.convoy)
  return request && <CreateConvoy key={`${request.project}|${request.issues.map(({ id }) => id).join()}`} request={request} />
}

function CreateConvoy({ request }: { request: ConvoyRequest }) {
  const { project } = request
  const id = useId()
  const context = useProjectCity(project)
  const [draft, setDraft] = useState<ConvoyDraft>({ ...NEW_CONVOY, title: request.issues[0]?.title ?? '', issues: request.issues })
  const [chosenCity, setCity] = useState(request.city)
  const [step, setStep] = useState<'form' | 'pick' | 'review' | 'created'>('form')
  const edit = (change: Partial<ConvoyDraft>) => setDraft(now => ({ ...now, ...change }))

  const matches = context.data?.matches ?? []
  const match = matches.find(({ city_path }) => city_path === chosenCity) ?? (chosenCity === null ? matches[0] : undefined)
  const city = match?.city_path ?? chosenCity
  const isRemote = context.data?.remote ?? false

  if (step === 'review' || step === 'created') {
    return (
      <CommandDialog
        program="gc" command="convoy create" preset={convoyPreset(draft)} place={{ projectPath: project, cityPath: city, rig: match?.rig_name }}
        intro={<p>The convoy {draft.issues.length > 0 ? `follows ${draft.issues.length === 1 ? 'this issue' : `these ${draft.issues.length} issues`}` : 'starts empty'}. No agent starts because of it. It can take half a minute until it is listed.</p>}
        onDone={() => setStep('created')}
        onClose={() => (step === 'created' ? closeConvoyRequest() : setStep('form'))}
      />
    )
  }
  const text = (name: 'owner' | 'target' | 'notify', label: string, helper: string) => (
    <Field id={`${id}-${name}`} label={label} helper={helper}>
      <TextInput id={`${id}-${name}`} value={draft[name]} maxLength={256} onChange={event => edit({ [name]: event.target.value })} />
    </Field>
  )
  return (
    <>
      <Dialog.Root open onOpenChange={open => { if (!open) closeConvoyRequest() }}>
        <Dialog.Content size="form" aria-describedby={undefined}>
          <Dialog.Header>Create convoy</Dialog.Header>
          <Dialog.Body>
            {project !== null && context.isPending ? <p role="status">Looking for the city…</p>
              : context.error ? <Problem>{errorMessage(context.error)}</Problem>
              : isRemote ? <Problem>The project is on another computer. Run <code className="font-mono text-xs">gc convoy create</code> there.</Problem>
              : !city ? <Problem>{project ? projectBaseName(project) : 'This project'} is not part of a city.</Problem>
              : (
                <form id={id} className="space-y-4" onSubmit={event => { event.preventDefault(); if (draft.title.trim()) setStep('review') }}>
                  {matches.length > 1 && request.city === null && (
                    <Field id={`${id}-city`} label="City">
                      <select id={`${id}-city`} className={selectClass} value={city} onChange={event => setCity(event.target.value)}>
                        {matches.map(({ city_name, city_path }) => <option key={city_path} value={city_path}>{city_name}</option>)}
                      </select>
                    </Field>
                  )}
                  <Field id={`${id}-title`} label="Name">
                    <TextInput id={`${id}-title`} required value={draft.title} maxLength={256} onChange={event => edit({ title: event.target.value })} />
                  </Field>
                  <section aria-label="Issues" className="space-y-2">
                    <h3 className="text-sm font-medium">Issues</h3>
                    {draft.issues.length > 0 && (
                      <ul className="divide-y divide-(--color-border) rounded-md border border-(--color-border)">
                        {draft.issues.map(issue => (
                          <li key={issue.id} className="flex items-center gap-2 px-3 py-1">
                            <span className="shrink-0 font-mono text-xs text-(--color-fg-muted)">{issue.id}</span>
                            <span className="min-w-0 flex-1 truncate">{issue.title}</span>
                            <Button size="xs" variant="ghost" aria-label={`Leave out ${issue.id}`} onClick={() => edit({ issues: draft.issues.filter(other => other !== issue) })}><Icon name="X" size="sm" /></Button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {match
                      ? <Button size="sm" leadingIcon={<Icon name="Plus" size="sm" />} onClick={() => setStep('pick')}>Add issue…</Button>
                      : <p className="text-xs text-(--color-fg-muted)">The open project does not belong to this city, so its issues cannot be added. Issues can be added to the convoy later.</p>}
                    {match && draft.issues.length === 0 && <p className="text-xs text-(--color-fg-muted)">Issues of {projectBaseName(project!)} can be added now or later.</p>}
                  </section>
                  {text('target', 'Target branch', 'Optional. The work on these issues goes to this branch.')}
                  <Field id={`${id}-merge`} label="Merge method" helper="How agents bring finished work to the target branch.">
                    <select id={`${id}-merge`} className={selectClass} value={draft.merge} onChange={event => edit({ merge: event.target.value as ConvoyDraft['merge'] })}>
                      <option value="">Not set</option>
                      <option value="direct">Direct: push to the branch</option>
                      <option value="mr">Merge request: open a pull request</option>
                      <option value="local">Local: merge without pushing</option>
                    </select>
                  </Field>
                  {text('owner', 'Owner', 'Optional. The agent or person who manages the convoy, such as mayor.')}
                  {text('notify', 'Notify', 'Optional. Who gets mail when all issues are done. Enter human for yourself.')}
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-(--color-accent)" checked={draft.owned} onChange={event => edit({ owned: event.target.checked })} />
                    <span>Keep open until it is finished by hand<span className="block text-xs text-(--color-fg-muted)">Otherwise Gas City closes the convoy when all issues are done.</span></span>
                  </label>
                </form>
              )}
          </Dialog.Body>
          <Dialog.Footer>
            <Button onClick={closeConvoyRequest}>Cancel</Button>
            <Button type="submit" form={id} variant="primary" disabled={!city || isRemote || !draft.title.trim()}>Review…</Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
      {step === 'pick' && (
        <TaskPickerModal
          title="Add an issue to the convoy" onClose={() => setStep('form')}
          onSelect={({ id: issue, title }) => {
            edit({ issues: [...draft.issues.filter(other => other.id !== issue), { id: issue, title }], title: draft.title || title })
            setStep('form')
          }}
        />
      )}
    </>
  )
}

const Problem = ({ children }: { children: ReactNode }) => <p role="alert">{children}</p>
