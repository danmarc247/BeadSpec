import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ProjectSettings } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { Button } from '../../ui/Button'
import { StoreLine } from '../PlanningStore'
import { FIELD } from './saving'
import { SettingsForm, TextList, useSettingsForm } from './SettingsForm'

/** The project's own OpenSpec settings: workflow, context, rules and guidance. */
export function ProjectConfiguration({ project }: { project: string }) {
  const id = useId()
  const [added, setAdded] = useState('')
  const state = useSettingsForm<ProjectSettings>({
    project, queryKey: ['project-settings', project],
    read: () => commands.getProjectSettings(project),
    write: (form, hash, accept) => commands.saveProjectSettings(project, form, hash, accept),
  })
  const schemas = useQuery({ queryKey: ['spec-schemas', project], queryFn: () => unwrap(commands.listWorkflowSchemas(project)), retry: false })
  const names = (schemas.data ?? []).map(schema => schema.name)
  const documents = [...new Set((schemas.data ?? []).flatMap(schema => schema.artifacts))]
  return (
    <div className="space-y-4">
      <p>These settings apply to every change of this project. Coding agents get the context and the rules with their instructions.</p>
      <StoreLine project={project} />
      <SettingsForm project={project} state={state} title="Project configuration">
        {form => {
          const free = documents.filter(document => !form.rules.some(rule => rule.document === document))
          return (
            <>
              <label htmlFor={`${id}-schema`} className="block font-medium text-(--color-fg)">Workflow for new changes
                <select id={`${id}-schema`} className={FIELD} value={form.schema} onChange={event => state.change({ schema: event.target.value })}>
                  <option value="">Not set (spec-driven)</option>
                  {[...new Set([...names, form.schema])].filter(Boolean).map(name => <option key={name}>{name}</option>)}
                </select>
              </label>
              <label htmlFor={`${id}-context`} className="block font-medium text-(--color-fg)">Context
                <textarea id={`${id}-context`} rows={5} className={FIELD} value={form.context} onChange={event => state.change({ context: event.target.value })} />
              </label>
              <p className="-mt-3 text-xs">Constraints that the code does not show, for example supported platforms or the language of the documents.</p>
              <section className="space-y-3">
                <h3 className="font-medium text-(--color-fg)">Rules for documents</h3>
                {form.rules.map((entry, at) => (
                  <TextList
                    key={entry.document} label={entry.document} item="rule" values={entry.rules}
                    onChange={rules => state.change({ rules: rules.length ? form.rules.map((other, i) => (i === at ? { ...entry, rules } : other)) : form.rules.filter((_, i) => i !== at) })}
                  />
                ))}
                {free.length > 0 && (
                  <div className="flex items-end gap-2">
                    <label htmlFor={`${id}-document`} className="block min-w-0 flex-1">Document
                      <select id={`${id}-document`} className={FIELD} value={free.includes(added) ? added : free[0]} onChange={event => setAdded(event.target.value)}>
                        {free.map(document => <option key={document}>{document}</option>)}
                      </select>
                    </label>
                    <Button onClick={() => state.change({ rules: [...form.rules, { document: free.includes(added) ? added : free[0], rules: [''] }] })}>Add rules</Button>
                  </div>
                )}
              </section>
              <TextList label="Guidance for building" item="entry" values={form.apply_guidance} onChange={apply_guidance => state.change({ apply_guidance })} />
              <TextList label="Guidance for archiving" item="entry" values={form.archive_guidance} onChange={archive_guidance => state.change({ archive_guidance })} />
            </>
          )
        }}
      </SettingsForm>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" loading={state.isSaving} disabled={!state.isChanged || state.isSaving} onClick={() => void state.submit()}>Check and save</Button>
        {state.isChanged && <Button variant="ghost" disabled={state.isSaving} onClick={state.discard}>Discard changes</Button>}
      </div>
    </div>
  )
}
