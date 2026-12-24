import { useId } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ChangeDetails } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { StoreLine } from '../PlanningStore'
import { FIELD } from './saving'
import { SettingsForm, TextList, useSettingsForm } from './SettingsForm'

/** The settings that OpenSpec keeps beside the documents of a change. */
export function ChangeDetailsDialog({ project, change, onClose }: { project: string; change: string; onClose: () => void }) {
  const id = useId()
  const state = useSettingsForm<ChangeDetails>({
    project, queryKey: ['change-details', project, change],
    read: () => commands.getChangeDetails(project, change),
    write: (form, hash, accept) => commands.saveChangeDetails(project, change, form, hash, accept),
  })
  const schemas = useQuery({ queryKey: ['spec-schemas', project], queryFn: () => unwrap(commands.listWorkflowSchemas(project)), retry: false })
  const submit = async () => { if (await state.submit()) onClose() }
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !state.isSaving) onClose() }}>
      <Dialog.Content>
        <Dialog.Header>Details of {change}</Dialog.Header>
        <Dialog.Body className="space-y-3">
          <StoreLine project={project} />
          <SettingsForm project={project} state={state} title={`Details of ${change}`}>
            {form => (
              <>
                <label htmlFor={`${id}-goal`} className="block font-medium text-(--color-fg)">Goal
                  <textarea id={`${id}-goal`} rows={2} className={FIELD} value={form.goal} onChange={event => state.change({ goal: event.target.value })} />
                </label>
                <label htmlFor={`${id}-schema`} className="block font-medium text-(--color-fg)">Workflow
                  <select id={`${id}-schema`} className={FIELD} value={form.schema} onChange={event => state.change({ schema: event.target.value })}>
                    <option value="">{form.preset ? 'From the preset' : 'Choose a workflow'}</option>
                    {[...new Set([...(schemas.data ?? []).map(schema => schema.name), form.schema])].filter(Boolean).map(name => <option key={name}>{name}</option>)}
                  </select>
                </label>
                <p className="-mt-2 text-xs">Another workflow asks for other documents. Existing files stay.</p>
                <label htmlFor={`${id}-preset`} className="block font-medium text-(--color-fg)">Preset (optional)
                  <input id={`${id}-preset`} className={FIELD} value={form.preset} autoComplete="off" spellCheck={false} onChange={event => state.change({ preset: event.target.value })} />
                </label>
                <label htmlFor={`${id}-created`} className="block font-medium text-(--color-fg)">Created
                  <input id={`${id}-created`} type="date" className={FIELD} value={form.created} onChange={event => state.change({ created: event.target.value })} />
                </label>
                <TextList label="Affected areas" item="area" values={form.affected_areas} onChange={affected_areas => state.change({ affected_areas })} />
                <fieldset className="@container">
                  <legend className="mb-1 font-medium text-(--color-fg)">Initiative (optional)</legend>
                  <div className="grid gap-3 @sm:grid-cols-2">
                    <label htmlFor={`${id}-store`} className="block">Store
                      <input id={`${id}-store`} className={FIELD} value={form.initiative_store} autoComplete="off" spellCheck={false} onChange={event => state.change({ initiative_store: event.target.value })} />
                    </label>
                    <label htmlFor={`${id}-initiative`} className="block">Name in the store
                      <input id={`${id}-initiative`} className={FIELD} value={form.initiative_id} autoComplete="off" spellCheck={false} onChange={event => state.change({ initiative_id: event.target.value })} />
                    </label>
                  </div>
                </fieldset>
                <label className="flex items-center gap-2 font-medium text-(--color-fg)">
                  <input type="checkbox" className="accent-(--color-accent)" checked={form.skip_specs} onChange={event => state.change({ skip_specs: event.target.checked })} />This change needs no specs
                </label>
                <p className="-mt-2 text-xs">For work that changes no requirement, such as tooling. The checks then accept the change without delta specs.</p>
                <TextList label="Specs to retire" item="spec" values={form.retire_capabilities} onChange={retire_capabilities => state.change({ retire_capabilities })} />
              </>
            )}
          </SettingsForm>
        </Dialog.Body>
        <Dialog.Footer>
          <Button disabled={state.isSaving} onClick={onClose}>Close</Button>
          <Button variant="primary" loading={state.isSaving} disabled={!state.isChanged || state.isSaving} onClick={() => void submit()}>Save details</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
