import { useId, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ChangePlan, ChangeSource } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { capabilityProblem, deltaTemplate, documentRows, exampleFor, isPattern, isSpecs, newFileProblem, type DocumentRow } from '../../../lib/openspec/planningFiles'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Icon } from '../../ui/Icon'
import { Notice, Section } from '../parts'
import { ChangeDetailsDialog } from './ChangeDetailsDialog'
import { FileEditor } from './FileEditor'
import { FIELD } from './saving'

interface ChangeDocumentsProps {
  project: string
  source: ChangeSource
  /** Missing while OpenSpec does not answer. The files are still listed. */
  plan: ChangePlan | undefined
  canEdit: boolean
  onOpen: (path: string) => void
}

type Task =
  | { kind: 'edit'; path: string }
  | { kind: 'create'; row: DocumentRow; output: string }
  | { kind: 'spec' }
  | { kind: 'details' }

/** Every document of a change: open it, edit it, or write one that is missing. */
export function ChangeDocuments({ project, source, plan, canEdit, onOpen }: ChangeDocumentsProps) {
  const [task, setTask] = useState<Task | null>(null)
  const folder = `openspec/changes/${source.is_archived ? 'archive/' : ''}${source.change}/`
  const existing = [...source.documents, ...source.capabilities.map(({ delta }) => delta)].map(({ path }) => path.slice(folder.length)).sort()
  const rows = documentRows(plan ?? { artifacts: [] }, existing)
  const specs = plan?.artifacts.find(isSpecs)
  const close = () => setTask(null)
  return (
    <Section
      title="Documents"
      aside={canEdit && (
        <span className="flex flex-wrap justify-end gap-1">
          <Button variant="ghost" size="xs" onClick={() => setTask({ kind: 'details' })}>Edit details</Button>
          {specs && <Button variant="ghost" size="xs" leadingIcon={<Icon name="Plus" size="sm" />} onClick={() => setTask({ kind: 'spec' })}>New delta spec</Button>}
        </span>
      )}
    >
      <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
        {rows.map(row => (
          <li key={row.id} className="px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium text-(--color-fg)">{row.label}</span>
              {row.detail && <span className="text-(--color-fg-muted)">{row.detail}</span>}
              {canEdit && row.create && (
                <Button size="xs" className="ml-auto" aria-label={`Create ${row.label} from template`} onClick={() => setTask({ kind: 'create', row, output: row.create! })}>
                  {row.files.length > 0 ? 'Add from template' : 'Create from template'}
                </Button>
              )}
            </div>
            {row.files.length > 0 && (
              <ul className="mt-0.5">
                {row.files.map(path => (
                  <li key={path} className="flex min-w-0 items-center gap-2">
                    <Button variant="link" size="xs" className="min-w-0 px-0 font-mono" title={path} onClick={() => onOpen(path)}><span className="truncate">{path}</span></Button>
                    {canEdit && <Button variant="ghost" size="xs" className="ml-auto" aria-label={`Edit ${path}`} onClick={() => setTask({ kind: 'edit', path })}>Edit</Button>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
        {rows.length === 0 && <li className="px-3 py-2 text-sm text-(--color-fg-muted)">This change has no documents yet.</li>}
      </ul>
      {task?.kind === 'edit' && <FileEditor project={project} path={folder + task.path} title={`Edit ${task.path}`} onClose={close} />}
      {task?.kind === 'create' && <NewDocument project={project} change={source.change} folder={folder} artifact={task.row.id} output={task.output} title={task.row.label} existing={existing} onClose={close} />}
      {task?.kind === 'spec' && specs && <NewDeltaSpec project={project} source={source} folder={folder} artifact={specs.id} onClose={close} />}
      {task?.kind === 'details' && <ChangeDetailsDialog project={project} change={source.change} onClose={close} />}
    </Section>
  )
}

/** The template of a document, as OpenSpec gives it to coding agents. */
const useTemplate = (project: string, change: string, artifact: string) => useQuery({
  queryKey: ['openspec-report', project, `artifact:${artifact}:${change}`, 'template'],
  queryFn: async () => String((JSON.parse(await unwrap(commands.inspectOpenSpec(project, `artifact:${artifact}:${change}`))) as { template?: unknown }).template ?? ''),
  retry: false, staleTime: 0,
})

interface NewDocumentProps { project: string; change: string; folder: string; artifact: string; output: string; title: string; existing: string[]; onClose: () => void }

function NewDocument({ project, change, folder, artifact, output, title, existing, onClose }: NewDocumentProps) {
  const template = useTemplate(project, change, artifact)
  const [path, setPath] = useState(isPattern(output) ? '' : output)
  const [entered, setEntered] = useState(exampleFor(output))
  const id = useId()
  const problem = newFileProblem(output, entered, existing)
  if (path && template.isFetched && !template.isFetching) return (
    <FileEditor
      project={project} path={folder + path} title={`New document: ${title}`} initial={template.data ?? ''} onClose={onClose}
      about={template.error ? <Notice tone="warning">The template could not be read, so the document starts empty. {String(template.error)}</Notice> : <p>The text below is the template of the workflow. Replace it with your own.</p>}
    />
  )
  return (
    <SmallForm title={`New document: ${title}`} problem={problem} isBusy={!!path} onSubmit={() => setPath(entered)} onClose={onClose}>
      <label htmlFor={id} className="block font-medium text-(--color-fg)">Path in the change
        <input id={id} className={FIELD} value={entered} autoComplete="off" spellCheck={false} onChange={event => setEntered(event.target.value)} />
      </label>
      <p className="text-xs">{problem ?? <>The workflow looks for <code>{output}</code>.</>}</p>
    </SmallForm>
  )
}

function NewDeltaSpec({ project, source, folder, artifact, onClose }: { project: string; source: ChangeSource; folder: string; artifact: string; onClose: () => void }) {
  const template = useTemplate(project, source.change, artifact)
  const specs = useQuery({ queryKey: ['spec-list', project], queryFn: () => unwrap(commands.readMainSpecs(project)) })
  const taken = source.capabilities.map(capability => capability.id)
  const [chosen, setChosen] = useState('')
  const [name, setName] = useState('')
  const [isReady, setReady] = useState(false)
  const id = useId()
  const main = (specs.data ?? []).filter(spec => spec.file).map(spec => spec.id)
  const capability = chosen || name.trim()
  const problem = capabilityProblem(capability, taken)
  const isNew = !main.includes(capability)
  if (isReady && template.isFetched && !template.isFetching) return (
    <FileEditor
      project={project} path={`${folder}specs/${capability}/spec.md`} title={`New delta spec: ${capability}`} initial={deltaTemplate(template.data ?? '', isNew)} onClose={onClose}
      about={template.error ? <Notice tone="warning">The template could not be read, so the document starts empty. {String(template.error)}</Notice>
        : <p>{isNew ? 'This spec does not exist yet. Archiving creates it.' : 'Archiving merges these requirements into the existing spec.'} Requirements stand below “ADDED”, “MODIFIED”, “REMOVED” or “RENAMED Requirements”.</p>}
    />
  )
  return (
    <SmallForm title="New delta spec" problem={problem} isBusy={isReady} onSubmit={() => setReady(true)} onClose={onClose}>
      <p>A delta spec holds the requirements that this change adds, changes or removes in one spec.</p>
      {specs.error && <Notice tone="danger" role="alert">{String(specs.error)}</Notice>}
      <label htmlFor={`${id}-spec`} className="block font-medium text-(--color-fg)">Spec
        <select id={`${id}-spec`} className={FIELD} value={chosen} onChange={event => setChosen(event.target.value)}>
          <option value="">A new spec</option>
          {main.map(spec => <option key={spec} value={spec} disabled={taken.includes(spec)}>{spec}{taken.includes(spec) ? ' (in this change)' : ''}</option>)}
        </select>
      </label>
      {!chosen && (
        <label htmlFor={`${id}-name`} className="block font-medium text-(--color-fg)">Name of the new spec
          <input id={`${id}-name`} className={FIELD} value={name} placeholder="identity/keys" autoComplete="off" spellCheck={false} onChange={event => setName(event.target.value)} />
        </label>
      )}
      {!chosen && <p className="text-xs">{(name && problem) || 'Lower case letters, digits and hyphens. A slash puts the spec into a subfolder.'}</p>}
    </SmallForm>
  )
}

function SmallForm({ title, problem, isBusy, onSubmit, onClose, children }: {
  title: string; problem: string | null; isBusy: boolean; onSubmit: () => void; onClose: () => void; children: React.ReactNode
}) {
  const id = useId()
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <Dialog.Content>
        <Dialog.Header>{title}</Dialog.Header>
        <Dialog.Body>
          <form id={id} className="space-y-3" onSubmit={(event: FormEvent) => { event.preventDefault(); if (!problem) onSubmit() }}>{children}</form>
        </Dialog.Body>
        <Dialog.Footer>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form={id} variant="primary" loading={isBusy} disabled={!!problem}>Continue</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
