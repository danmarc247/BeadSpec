import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateSpecs } from '../../hooks/useSpecReview'
import { commands, listChanges, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { changeNameProblem, suggestChangeName } from '../../lib/openspec/changeName'
import { cn } from '../../lib/cn'
import { openProjectPrompt } from '../../stores/changePrompt'
import { useTextDraft } from '../../stores/textDrafts'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { SkippedActions, useOperationActions } from './LifecycleActions'
import { Notice } from './parts'
import { StoreLine } from './PlanningStore'
import { useLinkedPresets } from './Presets'

const FIELD = 'mt-1 block w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-2 text-sm text-(--color-fg) placeholder:text-(--color-fg-subtle) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-accent)'

export function NewChangeDialog({ project, onClose, onCreated }: { project: string; onClose: () => void; onCreated: (name: string) => void }) {
  const client = useQueryClient()
  const [description, setDescription] = useTextDraft(`new-change\n${project}`)
  const [typedName, setTypedName] = useState<string | null>(null)
  const [goal, setGoal] = useState('')
  const [preset, setPreset] = useState('')
  const [schema, setSchema] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const changes = useQuery({ queryKey: ['openspec-changes', project], queryFn: () => listChanges(project) })
  const schemas = useQuery({
    queryKey: ['spec-schemas', project], queryFn: () => unwrap(commands.listWorkflowSchemas(project)), retry: false,
  })

  const presets = useLinkedPresets(project)
  const linked = presets.data?.links.flatMap(link => link.presets) ?? []

  const actions = useOperationActions(project, { operation: 'create', preset: schema ? null : preset || null, schema: schema || null })

  const name = typedName ?? suggestChangeName(description)
  const problem = changeNameProblem(name, changes.data?.map(change => change.name) ?? [])
  const chosen = schemas.data?.find(option => option.name === schema)

  const create = async (event: FormEvent) => {
    event.preventDefault()
    if (!name || problem || creating) return
    setCreating(true)
    setError(null)
    try {
      await unwrap(commands.createChange(project, { name, description: description.trim(), goal: goal.trim(), preset: schema ? null : preset || null, schema: schema || null }))
      setDescription('')
      await invalidateSpecs(client, project)
      onCreated(name)
    } catch (reason) {
      setError(errorMessage(reason, 'Could not create change.'))
      setCreating(false)
    }
  }

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !creating) onClose() }}>
      <Dialog.Content>
        <form onSubmit={event => void create(event)}>
          <Dialog.Header>New change</Dialog.Header>
          <Dialog.Body className="space-y-4">
            <StoreLine project={project} />
            {(error ?? schemas.error) && <Notice tone="danger" role="alert"><span className="whitespace-pre-wrap">{error ?? String(schemas.error)}</span></Notice>}
            {presets.data?.problem && (
              <Notice tone="warning" role="alert">
                OpenSpec cannot use the linked presets, so it creates no change. <span className="whitespace-pre-wrap">{presets.data.problem.message}</span>
              </Notice>
            )}
            <label htmlFor="new-change-description" className="block text-sm font-medium text-(--color-fg)">
              What should change, and why?
              <textarea
                id="new-change-description" rows={3} value={description} onChange={event => setDescription(event.target.value)}
                placeholder="Show tide times on the berth map, so clerks see when deep vessels can enter" className={cn(FIELD, 'resize-y font-normal')}
              />
            </label>
            <label htmlFor="new-change-name" className="block text-sm font-medium text-(--color-fg)">
              Name
              <input
                id="new-change-name" value={name} onChange={event => setTypedName(event.target.value)} autoComplete="off" spellCheck={false}
                aria-invalid={!!problem} aria-describedby="new-change-name-help" placeholder="show-tide-times" className={cn(FIELD, 'font-mono font-normal')}
              />
            </label>
            <p id="new-change-name-help" className={cn('text-xs', problem ? 'text-(--color-fg)' : 'text-(--color-fg-subtle)')}>
              {problem ?? 'The name of the folder in openspec/changes. It cannot be changed here later.'}
            </p>
            <p className="text-xs text-(--color-fg-muted)">
              This makes an empty change. <Button variant="link" size="xs" className="h-auto px-0" disabled={creating} onClick={() => { onClose(); openProjectPrompt(project) }}>Let an agent write the documents…</Button>
            </p>
            <label htmlFor="new-change-goal" className="block text-sm font-medium text-(--color-fg)">
              Goal (optional)
              <input
                id="new-change-goal" value={goal} onChange={event => setGoal(event.target.value)} autoComplete="off"
                placeholder="Clerks turn away no vessel that could have entered" className={cn(FIELD, 'font-normal')}
              />
            </label>
            {linked.length > 0 && (
              <label htmlFor="new-change-preset" className="block text-sm font-medium text-(--color-fg)">
                Preset
                <select id="new-change-preset" value={schema ? '' : preset} disabled={!!schema} onChange={event => setPreset(event.target.value)} className={cn(FIELD, 'font-normal')}>
                  <option value="">{schema ? 'No preset' : `${linked[0]} (project default)`}</option>
                  {linked.slice(1).map(option => <option key={option} value={option}>{option}</option>)}
                </select>
                <span className="mt-1 block text-xs font-normal text-(--color-fg-subtle)">
                  {schema ? 'A change with a chosen workflow has no preset.' : `“${preset || linked[0]}” sets the workflow, context and rules of the change.`}
                </span>
              </label>
            )}
            {(schemas.data?.length ?? 0) > 1 && (
              <label htmlFor="new-change-schema" className="block text-sm font-medium text-(--color-fg)">
                Workflow
                <select id="new-change-schema" value={schema} onChange={event => setSchema(event.target.value)} className={cn(FIELD, 'font-normal')}>
                  <option value="">{linked.length > 0 ? 'From the preset' : 'Project default'}</option>
                  {schemas.data?.map(option => <option key={option.name} value={option.name}>{option.name}</option>)}
                </select>
                {chosen && <span className="mt-1 block text-xs font-normal text-(--color-fg-subtle)">{chosen.description || chosen.artifacts.join(', ')}</span>}
              </label>
            )}
            <SkippedActions operation="create" actions={actions.data} onPrompt={() => { onClose(); openProjectPrompt(project) }} />
          </Dialog.Body>
          <Dialog.Footer>
            <Button variant="ghost" size="sm" disabled={creating} onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" size="sm" loading={creating} disabled={!name || !!problem}>Create change</Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog.Root>
  )
}
