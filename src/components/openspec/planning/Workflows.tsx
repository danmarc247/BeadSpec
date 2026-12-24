import { useId, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { WorkflowDefinition } from '../../../bindings'
import { usePlanningHome } from '../../../hooks/usePlanningHome'
import { commands, unwrap } from '../../../ipc'
import { artifactLabel } from '../../../lib/openspec/stages'
import { isSshProject } from '../../../lib/projectPath'
import { CommandAction, CommandDialog } from '../../cli/CommandAction'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { ImportWorkflow } from '../ImportWorkflow'
import { Chip, Notice } from '../parts'
import { StoreLine } from '../PlanningStore'
import { FileEditor } from './FileEditor'
import { FIELD, invalidatePlanning } from './saving'

const SOURCES: Record<string, string> = { project: 'This project', user: 'This computer', package: 'Part of OpenSpec' }
const DOCUMENTS = ['proposal', 'specs', 'design', 'tasks']
const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

/** Workflows are kept beside the changes, which can be in a store. */
const usePlace = (project: string) => ({ projectPath: usePlanningHome(project).data?.home?.folder ?? project })

/** Lists every workflow with its documents and templates. Workflows of the project can be edited. */
export function Workflows({ project }: { project: string }) {
  const client = useQueryClient()
  const [isCreating, setCreating] = useState(false)
  const [isImporting, setImporting] = useState(false)
  const reload = () => void invalidatePlanning(client, project)
  const workflows = useQuery({
    queryKey: ['workflow-definitions', project], queryFn: () => unwrap(commands.listWorkflowDefinitions(project)), retry: false,
  })
  return (
    <div className="space-y-3">
      <p>A workflow, also called a schema, says which documents a change needs, in which order they are written, and which template each one starts from.</p>
      <StoreLine project={project} />
      <div className="flex flex-wrap gap-2">
        <Button leadingIcon={<Icon name="Plus" size="sm" />} onClick={() => setCreating(true)}>New workflow</Button>
        {!isSshProject(project) && <Button onClick={() => setImporting(true)}>Import…</Button>}
      </div>
      {workflows.isPending && <Skeleton className="h-32 w-full" />}
      {workflows.error && <Notice tone="danger" role="alert" action={<Button size="xs" onClick={() => void workflows.refetch()}>Try again</Button>}>{String(workflows.error)}</Notice>}
      {workflows.data?.map(workflow => <Workflow key={`${workflow.source}/${workflow.name}`} project={project} workflow={workflow} onChanged={reload} />)}
      {isImporting && <ImportWorkflow project={project} onClose={() => setImporting(false)} />}
      {isCreating && <NewWorkflow project={project} taken={(workflows.data ?? []).map(workflow => workflow.name)} onCreated={reload} onClose={() => setCreating(false)} />}
    </div>
  )
}

function Workflow({ project, workflow, onChanged }: { project: string; workflow: WorkflowDefinition; onChanged: () => void }) {
  const { name, source, documents, files } = workflow
  const [editing, setEditing] = useState<string | null>(null)
  const [isAdding, setAdding] = useState(false)
  const isOwn = source === 'project'
  const base = `openspec/schemas/${name}/`
  const place = usePlace(project)
  const short = (path: string) => path.startsWith(base) ? path.slice(base.length) : path
  return (
    <details className="rounded-lg border border-(--color-border)">
      <summary className="cursor-pointer px-3 py-2.5">
        <span className="font-medium text-(--color-fg)">{name}</span>
        <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">
          <Chip>{SOURCES[source] ?? source}</Chip>
          {workflow.is_default && <Chip tone="info">Used for new changes</Chip>}
          {workflow.problem && <Chip tone="danger">Cannot be read</Chip>}
        </span>
        {workflow.description && <span className="mt-1 block text-xs">{workflow.description}</span>}
      </summary>
      <div className="space-y-4 border-t border-(--color-border) p-3">
        {workflow.problem && <Notice tone="danger">{workflow.problem}</Notice>}
        {workflow.hides.length > 0 && <Notice tone="neutral">Replaces the workflow of the same name from: {workflow.hides.map(other => SOURCES[other] ?? other).join(', ')}.</Notice>}
        {documents.length > 0 && (
          <section>
            <h3 className="font-medium text-(--color-fg)">Documents</h3>
            <ol className="mt-1 divide-y divide-(--color-border)">
              {documents.map(document => (
                <li key={document.id} className="py-1.5 [overflow-wrap:anywhere]">
                  <span className="text-(--color-fg)">{artifactLabel(document.id)}</span> <code className="text-xs">{document.output}</code>
                  {document.output === workflow.tasks && <Chip className="ml-1">Task list</Chip>}
                  {document.description && <span className="block text-xs">{document.description}</span>}
                  <span className="block text-xs">Template: {document.template || 'none'}{document.requires.length > 0 && ` · After: ${document.requires.join(', ')}`}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
        <section>
          <h3 className="font-medium text-(--color-fg)">Files</h3>
          <p className="text-xs select-text [overflow-wrap:anywhere]">{workflow.folder}</p>
          <ul className="mt-1 divide-y divide-(--color-border)">
            {files.map(file => (
              <li key={file.path} className="py-1">
                <details>
                  <summary className="cursor-pointer [overflow-wrap:anywhere]"><code className="text-xs">{short(file.path)}</code></summary>
                  <pre className="mt-1 max-h-72 overflow-auto rounded-md bg-(--color-bg) p-2 font-mono text-xs whitespace-pre-wrap select-text [overflow-wrap:anywhere]">{file.text}</pre>
                </details>
                {isOwn && <Button variant="ghost" size="xs" className="-ml-2" aria-label={`Edit ${short(file.path)} of ${name}`} onClick={() => setEditing(file.path)}>Edit</Button>}
              </li>
            ))}
          </ul>
        </section>
        {!isOwn && <p className="text-xs">Copy this workflow into the project to change it. The copy gets its own name.</p>}
        <div className="flex flex-wrap gap-2">
          {isOwn && <Button size="sm" onClick={() => setAdding(true)}>New template</Button>}
          <CommandAction
            program="openspec" command="schema fork" place={place} preset={{ args: { source: name } }} fields={['name']} onDone={onChanged}
            intro={<p>Copies “{name}” with all its templates into <code>openspec/schemas</code>. Without a name the copy is called “{name}-custom”.</p>}
          >Copy…</CommandAction>
          <CommandAction program="openspec" command="schema validate" place={place} preset={{ args: { name } }}>Check…</CommandAction>
        </div>
      </div>
      {editing && (
        <FileEditor
          project={project} path={editing} title={`Edit ${short(editing)} of ${name}`} onClose={() => setEditing(null)}
          about={<p>{editing.endsWith('/schema.yaml') ? 'OpenSpec checks the text before it is saved. A new document needs its template first.' : 'New documents start with this text. Existing documents stay as they are.'}</p>}
        />
      )}
      {isAdding && <NewTemplate project={project} base={base} taken={files.map(file => short(file.path))} onClose={() => setAdding(false)} />}
    </details>
  )
}

function NewTemplate({ project, base, taken, onClose }: { project: string; base: string; taken: string[]; onClose: () => void }) {
  const id = useId()
  const [name, setName] = useState('')
  const [path, setPath] = useState<string | null>(null)
  const file = `templates/${name.trim().replace(/\.md$/, '')}.md`
  const problem = !/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(file.slice(10, -3)) ? 'Use letters, digits and hyphens. A slash makes a subfolder.'
    : taken.includes(file) ? 'This template exists already.' : null
  if (path) return (
    <FileEditor
      project={project} path={path} title="New template" initial={'## \n'} onClose={onClose}
      about={<p>Name this file as <code>template</code> of a document in schema.yaml afterwards.</p>}
    />
  )
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <Dialog.Content>
        <Dialog.Header>New template</Dialog.Header>
        <Dialog.Body>
          <form id={id} onSubmit={event => { event.preventDefault(); if (!problem) setPath(base + file) }}>
            <label htmlFor={`${id}-name`} className="block font-medium text-(--color-fg)">Name
              <input id={`${id}-name`} className={FIELD} value={name} placeholder="test-plan" autoComplete="off" spellCheck={false} onChange={event => setName(event.target.value)} />
            </label>
            <p className="mt-1 text-xs">{(name && problem) || `Becomes ${name ? file : 'a Markdown file in templates/'}`}</p>
          </form>
        </Dialog.Body>
        <Dialog.Footer>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form={id} variant="primary" disabled={!!problem}>Continue</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}

/** Asks for everything that `openspec schema init` can set. */
function NewWorkflow({ project, taken, onCreated, onClose }: { project: string; taken: string[]; onCreated: () => void; onClose: () => void }) {
  const id = useId()
  const place = usePlace(project)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [documents, setDocuments] = useState(DOCUMENTS)
  const [isDefault, setDefault] = useState(false)
  const [isAsking, setAsking] = useState(false)
  const problem = !NAME.test(name) ? 'Start with a letter. Use lower case letters, digits and single hyphens.'
    : taken.includes(name) ? 'There is a workflow with this name already.' : null
  if (isAsking) return (
    <CommandDialog
      program="openspec" command="schema init" place={place} onDone={onCreated} onClose={onClose}
      preset={{
        args: { name },
        flags: { description: description.trim(), artifacts: DOCUMENTS.filter(document => documents.includes(document)).join(','), [isDefault ? 'default' : 'no-default']: 'true' },
      }}
    />
  )
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <Dialog.Content>
        <Dialog.Header>New workflow</Dialog.Header>
        <Dialog.Body>
          <form id={id} className="space-y-4" onSubmit={event => { event.preventDefault(); if (!problem && documents.length) setAsking(true) }}>
            <div>
              <label htmlFor={`${id}-name`} className="block font-medium text-(--color-fg)">Name
                <input id={`${id}-name`} className={FIELD} value={name} maxLength={64} placeholder="quick-fix" autoComplete="off" spellCheck={false} onChange={event => setName(event.target.value)} />
              </label>
              {name && problem && <p className="mt-1 text-xs">{problem}</p>}
            </div>
            <label htmlFor={`${id}-description`} className="block font-medium text-(--color-fg)">Description (optional)
              <input id={`${id}-description`} className={FIELD} value={description} onChange={event => setDescription(event.target.value)} />
            </label>
            <fieldset>
              <legend className="font-medium text-(--color-fg)">Documents</legend>
              {DOCUMENTS.map(document => (
                <label key={document} className="mt-1 flex items-center gap-2">
                  <input
                    type="checkbox" className="accent-(--color-accent)" checked={documents.includes(document)}
                    onChange={event => setDocuments(event.target.checked ? [...documents, document] : documents.filter(other => other !== document))}
                  />{artifactLabel(document)}
                </label>
              ))}
              <p className="mt-1 text-xs">{documents.length ? 'Other documents can be added later in schema.yaml.' : 'Choose at least one document.'}</p>
            </fieldset>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="accent-(--color-accent)" checked={isDefault} onChange={event => setDefault(event.target.checked)} />Use it for new changes of this project
            </label>
          </form>
        </Dialog.Body>
        <Dialog.Footer>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form={id} variant="primary" disabled={!!problem || !documents.length}>Review…</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
