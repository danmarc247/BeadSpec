import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useFeatureFlag, useSettings } from '../../contexts/SettingsContext'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { contextLabels, describeSaveProblem, useIssueForm } from '../../hooks/useIssueForm'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useActiveProject, useProjectCapabilities, useWorkspaceContext } from '../../hooks/useProject'
import { useIsIssueViewOnly } from '../../hooks/useProjectPermission'
import { isWebCompanionBrowser } from '../../lib/ipcTransport'
import { useSimilarIssues } from '../../hooks/useSimilarIssues'
import { listChanges } from '../../ipc'
import { projectBaseName, projectOriginTag } from '../../lib/projectPath'
import { PRIORITIES, priorityLabel } from '../../lib/priority'
import { formatCombo, isMac } from '../../lib/shortcuts'
import { isGitContextLabel, useGitViews } from '../../stores/moduleSettings'
import {
  closeNewIssue, discardNewIssue, editNewIssue, EMPTY_DRAFT, ISSUE_TYPES, useNewIssue, type IssueDraft,
} from '../../stores/newIssue'
import { openCodeScan } from '../../stores/codeScan'
import { useActionContext } from '../actions/useActionContext'
import { MarkdownField } from '../task-detail/MarkdownField'
import { TaskPickerModal } from '../task-detail/TaskPickerModal'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field, TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { SimilarIssues } from './SimilarIssues'

/** The form for a new issue. It stays with the project it was opened in. */
export function NewIssueDialog() {
  const openFor = useNewIssue(state => state.openFor)
  const active = useActiveProject()
  const readOnly = useIsIssueViewOnly(openFor)
  const isHere = openFor !== null && openFor === active && !readOnly

  // The draft is kept for when the user comes back to that project.
  useEffect(() => { if (openFor !== null && !isHere) closeNewIssue() }, [openFor, isHere])

  return isHere && <NewIssueForm key={openFor} project={openFor} />
}

const SELECT = 'h-(--control-h) w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-1.5 text-sm text-(--color-fg)'

const isUntouched = (draft: IssueDraft) => JSON.stringify(draft) === JSON.stringify(EMPTY_DRAFT)

function NewIssueForm({ project }: { project: string }) {
  const id = useId()
  const client = useQueryClient()
  const { openTask } = useOpenTask()
  const { settings } = useSettings()
  const getContext = useActionContext()
  const [known] = useState(() => getContext().known())
  const draft = useNewIssue(state => state.drafts[project] ?? EMPTY_DRAFT)
  const edit = (patch: Partial<IssueDraft>) => editNewIssue(project, patch)
  const gitViews = useGitViews()
  // They keep the issue in the list, which shows this workspace only.
  const workspace = contextLabels(useWorkspaceContext()).filter(label => !draft.withoutLabels.includes(label))
  const form = useIssueForm(project, { ...draft, labels: [...workspace, ...draft.labels] })
  const browser = isWebCompanionBrowser()
  const similar = useSimilarIssues(browser ? null : project, draft.title)
  const [created, setCreated] = useState<{ id: string; title: string } | null>(null)
  const [pickingParent, setPickingParent] = useState(false)
  const titleField = useRef<HTMLInputElement>(null)
  const openButton = useRef<HTMLButtonElement>(null)
  // The form and the message about the new issue share one dialog, which places the focus only when it opens.
  useEffect(() => { (created ? openButton : titleField).current?.focus() }, [created])

  const save = async (event?: FormEvent) => {
    event?.preventDefault()
    // A label that is still in its field is added by the same key press, so read the draft again.
    const latest = useNewIssue.getState().drafts[project] ?? EMPTY_DRAFT
    const title = latest.title.trim()
    const newId = await form.submit({ ...latest, labels: [...workspace, ...latest.labels] })
    if (newId === null) return titleField.current?.focus()
    // "Create another" starts with the same type, labels and so on.
    edit({ title: '', description: '' })
    setCreated({ id: newId, title })
    void invalidateProjectData(client, project)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (!pickingParent && event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void save()
    }
  }

  const finish = () => { discardNewIssue(project); closeNewIssue() }

  if (created) {
    return (
      <Dialog.Root open onOpenChange={open => { if (!open) finish() }}>
        <Dialog.Content size="confirm" aria-describedby={undefined}>
          <Dialog.Header>{created.id} was created</Dialog.Header>
          <p className="px-5 py-4 text-sm break-words text-(--color-fg-muted)">{created.title}</p>
          <Dialog.Footer>
            <Button variant="ghost" className="mr-auto" onClick={finish}>Done</Button>
            <Button onClick={() => { setCreated(null); form.reset() }}>Create another</Button>
            <Button ref={openButton} variant="primary" onClick={() => { finish(); openTask(created.id, { pin: true }) }}>Open it</Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    )
  }

  const origin = projectOriginTag(project)
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) closeNewIssue() }}>
      <Dialog.Content
        size="wide"
        data-tour="new-issue"
        aria-describedby={undefined}
        onOpenAutoFocus={event => { event.preventDefault(); titleField.current?.focus() }}
        onKeyDown={onKeyDown}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-(--color-border) pr-5">
          <Dialog.Header className="min-w-0 border-0">New issue <span className="text-sm font-normal text-(--color-fg-subtle)">in {projectBaseName(project)}{origin && ` (${origin})`}</span></Dialog.Header>
          {!browser && <Button size="sm" variant="ghost" leadingIcon={<Icon name="ScanText" size="sm" />} onClick={() => { closeNewIssue(); openCodeScan(project) }}>Import from a code scan</Button>}
        </div>
        <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={event => void save(event)}>
          <fieldset disabled={form.saving} className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {form.failure && (
              <div role="alert" className="flex gap-2 rounded-md border border-(--color-danger)/40 bg-(--color-danger-subtle) px-3 py-2 text-sm text-(--color-fg)">
                <Icon name="CircleX" size="sm" className="mt-0.5 shrink-0 text-(--color-danger)" />
                <span className="min-w-0 break-words">{describeSaveProblem(form.failure)}</span>
              </div>
            )}

            <Field id={`${id}-title`} label="Title" error={form.titleError ?? undefined}>
              <TextInput
                ref={titleField} id={`${id}-title`} value={draft.title} invalid={form.titleError !== null} autoComplete="off"
                aria-describedby={form.titleError ? `${id}-title-error` : undefined} aria-required
                onChange={event => edit({ title: event.target.value })}
              />
            </Field>
            <SimilarIssues issues={similar} onOpen={id => { closeNewIssue(); openTask(id, { pin: true }) }} />

            <div>
              <div className="mb-1 text-sm font-medium text-(--color-fg)" aria-hidden>Description</div>
              <MarkdownField label="Description" value={draft.description} onChange={description => edit({ description })} project={project} placeholder="What is it about, and how do you know it is done? Markdown works here." />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <Field id={`${id}-type`} label="Type">
                <select id={`${id}-type`} className={SELECT} value={draft.issueType} onChange={event => edit({ issueType: event.target.value })}>
                  {ISSUE_TYPES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Field>
              <Field id={`${id}-priority`} label="Priority">
                <select id={`${id}-priority`} className={SELECT} value={draft.priority} onChange={event => edit({ priority: Number(event.target.value) })}>
                  {PRIORITIES.map(({ value }) => <option key={value} value={value}>{priorityLabel(value)}</option>)}
                </select>
              </Field>
              <Field id={`${id}-assignee`} label="Assignee">
                <TextInput id={`${id}-assignee`} list={`${id}-people`} value={draft.assignee} placeholder="Nobody yet" autoComplete="off" onChange={event => edit({ assignee: event.target.value })} />
                <datalist id={`${id}-people`}>
                  {[...new Set([settings.actor.trim(), ...known.assignees])].filter(Boolean).map(name => <option key={name} value={name}>{name}</option>)}
                </datalist>
              </Field>
            </div>

            <LabelsField
              id={`${id}-labels`}
              known={known.labels}
              labels={[...workspace.filter(label => gitViews || !isGitContextLabel(label)), ...draft.labels]}
              onAdd={label => edit({ labels: [...draft.labels.filter(other => other !== label), label] })}
              onRemove={label => edit(workspace.includes(label)
                ? { withoutLabels: [...draft.withoutLabels, label] }
                : { labels: draft.labels.filter(other => other !== label) })}
            />

            <div className="grid grid-cols-2 gap-3">
              {browser ? (
                <Field id={`${id}-parent`} label="Parent issue ID" helper="Optional. Beads may also add the parent’s labels.">
                  <TextInput
                    id={`${id}-parent`} value={draft.parent?.id ?? ''} autoComplete="off"
                    onChange={event => {
                      const parentId = event.target.value.trim()
                      edit({ parent: parentId ? { id: parentId, title: '' } : null })
                    }}
                  />
                </Field>
              ) : (
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm font-medium text-(--color-fg)">Parent issue</span>
                  <div className="flex items-center gap-1">
                    <Button className="min-w-0 flex-1 shrink justify-start font-normal" onClick={() => setPickingParent(true)} aria-label={draft.parent ? `Parent issue: ${draft.parent.id} · ${draft.parent.title}. Change` : 'Parent issue: None. Choose'}>
                      <span className="truncate">{draft.parent ? `${draft.parent.id} · ${draft.parent.title}` : 'None'}</span>
                    </Button>
                    {draft.parent && <IconButton label="Remove the parent" onClick={() => edit({ parent: null })}><Icon name="X" size="sm" /></IconButton>}
                  </div>
                  {draft.parent && <p className="text-xs text-(--color-fg-subtle)">Beads may also add the labels of the parent.</p>}
                </div>
              )}
              <ChangeField id={`${id}-change`} project={project} value={draft.change} onChange={change => edit({ change })} />
            </div>
          </fieldset>

          <Dialog.Footer>
            <span className="mr-auto text-xs text-(--color-fg-subtle)">
              {isUntouched(draft) ? `${formatCombo('mod+enter', isMac())} creates it` : 'Kept as a draft if you close this'}
            </span>
            {!isUntouched(draft) && <Button variant="ghost" disabled={form.saving} onClick={() => { discardNewIssue(project); form.reset(); titleField.current?.focus() }}>Clear</Button>}
            <Button onClick={closeNewIssue}>Close</Button>
            <Button type="submit" variant="primary" loading={form.saving}>Create issue</Button>
          </Dialog.Footer>
        </form>
        {pickingParent && (
          <TaskPickerModal onClose={() => setPickingParent(false)} onSelect={issue => { edit({ parent: { id: issue.id, title: issue.title } }); setPickingParent(false) }} />
        )}
      </Dialog.Content>
    </Dialog.Root>
  )
}

interface LabelsFieldProps {
  id: string
  labels: readonly string[]
  known: readonly string[]
  onAdd: (label: string) => void
  onRemove: (label: string) => void
}

function LabelsField({ id, labels, known, onAdd, onRemove }: LabelsFieldProps) {
  const [text, setText] = useState('')
  const add = () => {
    const label = text.trim()
    if (label && !labels.includes(label)) onAdd(label)
    setText('')
  }
  return (
    <Field id={id} label="Labels">
      <div className="flex flex-wrap items-center gap-1.5">
        {labels.map(label => (
          <span key={label} className="inline-flex max-w-full items-center gap-1 rounded-sm bg-(--color-surface-active) py-0.5 pr-0.5 pl-1.5 font-mono text-xs text-(--color-fg-muted)">
            <span className="truncate">{label}</span>
            <IconButton size="sm" label={`Remove ${label}`} className="h-4 min-w-4" onClick={() => onRemove(label)}><Icon name="X" size="sm" /></IconButton>
          </span>
        ))}
        <TextInput
          id={id} list={`${id}-known`} value={text} placeholder="Add a label, then Enter" autoComplete="off" className="w-52"
          onChange={event => setText(event.target.value)}
          // A label that was typed but not confirmed must not get lost.
          onBlur={add}
          onKeyDown={event => {
            if (event.key !== 'Enter' || !text.trim()) return
            add()
            // With Ctrl or Command it also creates the issue; see the form.
            if (!event.metaKey && !event.ctrlKey) event.preventDefault()
          }}
        />
        <datalist id={`${id}-known`}>{known.filter(label => !labels.includes(label)).map(label => <option key={label} value={label}>{label}</option>)}</datalist>
      </div>
    </Field>
  )
}

/** Links the issue to a plan. Absent when OpenSpec is off or the project has no open plan. */
function ChangeField({ id, project, value, onChange }: { id: string; project: string; value: string | null; onChange: (slug: string | null) => void }) {
  const enabled = useFeatureFlag('openspec')
  const hasOpenSpec = useProjectCapabilities()?.has_openspec ?? true
  const { data } = useQuery({ queryKey: ['openspec-changes', project], queryFn: () => listChanges(project), enabled: enabled && hasOpenSpec, retry: false })
  const open = data?.filter(change => !change.is_archived) ?? []
  if (!enabled || (open.length === 0 && value === null)) return null
  return (
    <Field id={id} label="Part of plan" helper="Links the issue to an OpenSpec change.">
      <select id={id} aria-describedby={`${id}-helper`} className={SELECT} value={value ?? ''} onChange={event => onChange(event.target.value || null)}>
        <option value="">None</option>
        {value !== null && !open.some(change => change.slug === value) && <option value={value}>{value}</option>}
        {open.map(change => <option key={change.slug} value={change.slug}>{change.slug}</option>)}
      </select>
    </Field>
  )
}
