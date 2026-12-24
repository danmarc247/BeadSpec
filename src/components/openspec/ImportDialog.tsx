import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ImportIssue, ImportPreview, ImportTask } from '../../bindings'
import { projectRef, useIssueChanges } from '../../hooks/useIssueChanges'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useTasks } from '../../hooks/useTasks'
import { commands, unwrap } from '../../ipc'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { runImport, type ImportRun } from '../../lib/importRunner'
import { countIssues } from '../../lib/issueChanges'
import {
  answer, answerOf, answersFor, canCreate, describeNew, importLabel, importSummary, isOpen, possibleFirst, startDraft, toChoices, toggleCreate,
  toggleFirst, waiting, type Answer, type ImportDraft, type Order, type Waiting,
} from '../../lib/openspec/importPlan'
import { FilterMenu, OptionList } from '../filters/FilterMenu'
import { HelpLink } from '../help/HelpLink'
import { Button } from '../ui/Button'
import { Chip as LabelChip } from '../ui/Chip'
import { Dialog } from '../ui/Dialog'
import { Skeleton } from '../ui/Skeleton'
import { StatusPill } from '../ui/StatusPill'
import { Notice, Section } from './parts'
import { StoreLine } from './PlanningStore'

interface ImportDialogProps {
  project: string
  /** The folder name of the change. */
  change: string
  onClose: () => void
}

type Phase = { step: 'choose' } | { step: 'running'; issues: number } | { step: 'done'; run: ImportRun }

/** Shows what an import of a change into Beads creates and what exists, and runs what was chosen. */
export function ImportDialog({ project, change, onClose }: ImportDialogProps) {
  const client = useQueryClient()
  const content = useRef<HTMLDivElement>(null)
  const [phase, setPhase] = useState<Phase>({ step: 'choose' })
  const [error, setError] = useState<string | null>(null)
  const { data: preview, error: previewError, isFetching, refetch } = useQuery({
    queryKey: ['import-preview', project, change],
    queryFn: () => unwrap(commands.previewImport(project, change)),
    // The preview must show the tasks and issues as they are now.
    staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  })

  const start = async (plan: ImportPreview, draft: ImportDraft) => {
    setError(null)
    setPhase({ step: 'running', issues: draft.create.size })
    try {
      setPhase({ step: 'done', run: await runImport(client, projectRef(project), change, toChoices(plan, draft)) })
    } catch (reason) {
      setError(errorMessage(reason))
      setPhase({ step: 'choose' })
      void refetch()
    }
  }

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && phase.step !== 'running') onClose() }}>
      <Dialog.Content
        ref={content} size="wide" aria-describedby={undefined}
        data-tour={preview && !isFetching && phase.step === 'choose' ? 'openspec-import' : undefined}
        // Not on the help button, which is the first control.
        onOpenAutoFocus={event => { event.preventDefault(); content.current?.focus() }}
      >
        <Dialog.Header className="flex items-center justify-between gap-3">
          <span className="min-w-0 break-words">Import “{change}” into Beads</span>
          <HelpLink topic="openspec.import" />
        </Dialog.Header>
        <StoreLine project={project} className="px-5 pt-3" />
        {phase.step === 'running' ? <Running issues={phase.issues} />
          : phase.step === 'done' ? <Result run={phase.run} onClose={onClose} />
          : preview && !isFetching && !previewError
            ? <Plan key={preview.fingerprint} project={project} preview={preview} error={error} onChanged={() => void refetch()} onClose={onClose} onStart={draft => void start(preview, draft)} />
            : (
              <>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4 text-sm text-(--color-fg-muted)">
                  {error && <Notice tone="danger" role="alert">{error}</Notice>}
                  {previewError && !isFetching ? (
                    <Notice tone="danger" role="alert" action={<Button size="xs" onClick={() => void refetch()}>Try again</Button>}>{errorMessage(previewError)}</Notice>
                  ) : (
                    <div role="status" className="space-y-3">
                      <p>Comparing the tasks with the issues in Beads…</p>
                      <Skeleton className="h-10 w-full" />
                      <Skeleton className="h-28 w-full" />
                    </div>
                  )}
                </div>
                <Dialog.Footer><Button size="sm" onClick={onClose}>Cancel</Button></Dialog.Footer>
              </>
            )}
      </Dialog.Content>
    </Dialog.Root>
  )
}

const ORDERS: ReadonlyArray<{ id: Order; label: string; text: string }> = [
  { id: 'texts', label: 'From the texts', text: 'A task waits for another one where its text says so, such as “after 1.2”.' },
  { id: 'chain', label: 'One after another', text: 'Each task waits for the one before it.' },
  { id: 'none', label: 'Any order', text: 'No task waits for another one. All of them are ready at once.' },
]

interface PlanProps {
  project: string
  preview: ImportPreview
  /** Why the last try did not work. */
  error: string | null
  onChanged: () => void
  onClose: () => void
  onStart: (draft: ImportDraft) => void
}

function Plan({ project, preview, error, onChanged, onClose, onStart }: PlanProps) {
  const [draft, setDraft] = useState(() => startDraft(preview))
  const order = useMemo(() => waiting(preview, draft), [preview, draft])
  const { epic, labels, tasks, removed, other } = preview
  const of = (...states: Array<ImportTask['state']>) => tasks.filter(task => states.includes(task.state))
  const [fresh, different, linked, done] = [of('new'), of('rewritten', 'renumbered', 'unclear'), of('linked'), of('done')]
  const nothing = draft.create.size + draft.rename.size === 0
  const isComplete = fresh.length + different.length + removed.length === 0

  return (
    <>
      {/* The body scrolls and can be without a control, so it needs a tab stop. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div tabIndex={0} role="region" aria-label="What the import does" className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm text-(--color-fg-muted) focus-visible:outline-offset-[-2px]">
        {error && <Notice tone="danger" role="alert">{error}</Notice>}
        <div className="space-y-2">
          <p role="status" className="text-(--color-fg)">
            {isComplete ? 'Every open task has an issue. There is nothing to import.' : importSummary(preview, draft)}
          </p>
          {draft.create.size > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="mr-1">Labels of new issues</span>
              {labels.map(label => <LabelChip key={label} label={label} />)}
            </div>
          )}
        </div>
        {epic && !isOpen(epic) && <ClosedEpic project={project} epic={epic} onReopened={onChanged} />}

        {fresh.length > 0 && (
          <Section title={`New tasks (${fresh.length})`}>
            {fresh.length + different.length > 1 && draft.create.size > 0 && (
              <OrderChoice order={draft.order} onChoose={next => setDraft({ ...draft, order: next })} />
            )}
            <div className="space-y-3">
              {bySection(fresh).map(([title, members]) => (
                <NewTasks key={members[0].line} title={title} tasks={members} preview={preview} draft={draft} order={order} onChange={setDraft} />
              ))}
            </div>
          </Section>
        )}
        {different.length > 0 && (
          <Section title={`Different from their issue (${different.length})`}>
            <Rows>
              {different.map(task => (
                <DifferentTask key={task.line} task={task} preview={preview} draft={draft} waits={order.get(task.line)} onChange={setDraft} />
              ))}
            </Rows>
          </Section>
        )}
        {removed.length > 0 && (
          <Section title={`No longer in tasks.md (${removed.length})`}>
            <Rows>{removed.map(issue => <IssueRow key={issue.id} issue={issue} />)}</Rows>
            <p className="mt-1.5 text-xs">These issues stay as they are. If one is not needed any more, close it yourself.</p>
          </Section>
        )}
        {(linked.length > 0 || done.length > 0 || other.length > 0) && (
          <div className="space-y-1.5">
            <Folded title="Tasks with an issue" count={linked.length} note="Nothing changes here.">
              {linked.map(task => <LinkedTask key={task.line} task={task} />)}
            </Folded>
            <Folded title="Finished tasks without an issue" count={done.length} note="They are ticked in tasks.md, so they get no issue.">
              {done.map(task => <TaskLine key={task.line} task={task} />)}
            </Folded>
            <Folded title="Other issues of this change" count={other.length} note="They have no task in tasks.md. Nothing changes here.">
              {other.map(issue => <IssueRow key={issue.id} issue={issue} />)}
            </Folded>
          </div>
        )}
      </div>
      <Dialog.Footer>
        {!nothing && <span className="mr-auto text-xs text-(--color-fg-subtle)">You can undo the import as long as its issues are not changed.</span>}
        <Button size="sm" onClick={onClose}>{isComplete ? 'Close' : 'Cancel'}</Button>
        {!isComplete && <Button size="sm" variant="primary" disabled={nothing} onClick={() => onStart(draft)}>{importLabel(draft)}</Button>}
      </Dialog.Footer>
    </>
  )
}

function bySection(tasks: readonly ImportTask[]): Array<[string | null, ImportTask[]]> {
  const groups: Array<[string | null, ImportTask[]]> = []
  for (const task of tasks) {
    const last = groups[groups.length - 1]
    if (last && last[0] === task.section) last[1].push(task)
    else groups.push([task.section, [task]])
  }
  return groups
}

function ClosedEpic({ project, epic, onReopened }: { project: string; epic: ImportIssue; onReopened: () => void }) {
  const { apply } = useIssueChanges()
  const { allTasks } = useTasks()
  const [isBusy, setBusy] = useState(false)
  const issue = allTasks.find(task => task.id === epic.id)
  const reopen = async () => {
    if (!issue) return
    setBusy(true)
    const changed = await apply(project, [issue], { kind: 'status', status: 'open' })
    setBusy(false)
    if (changed) onReopened()
  }
  return (
    <Notice tone="warning" action={issue && <Button size="xs" loading={isBusy} onClick={() => void reopen()}>Reopen {epic.id}</Button>}>
      The epic {epic.id} is closed. New issues would be part of a finished epic.
    </Notice>
  )
}

function OrderChoice({ order, onChoose }: { order: Order; onChoose: (order: Order) => void }) {
  const chosen = ORDERS.find(({ id }) => id === order)
  return (
    <div className="mb-3">
      <div role="group" aria-label="Order of the new issues" className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs">Order</span>
        {ORDERS.map(({ id, label }) => (
          <Button key={id} size="xs" aria-pressed={order === id} onClick={() => onChoose(id)}>{label}</Button>
        ))}
      </div>
      <p className="mt-1.5 text-xs">{chosen?.text ?? 'You set the order yourself. Choose one of these to start over.'}</p>
    </div>
  )
}

interface NewTasksProps {
  title: string | null
  tasks: readonly ImportTask[]
  preview: ImportPreview
  draft: ImportDraft
  order: ReadonlyMap<number, Waiting>
  onChange: (draft: ImportDraft) => void
}

function NewTasks({ title, tasks, preview, draft, order, onChange }: NewTasksProps) {
  const lines = tasks.map(task => task.line)
  const chosen = lines.filter(line => draft.create.has(line)).length
  return (
    <div className="rounded-lg border border-(--color-border)">
      {title && (
        <div className="border-b border-(--color-border) px-3 py-1.5">
          <Check
            checked={chosen === lines.length} mixed={chosen > 0 && chosen < lines.length}
            onChange={on => onChange(toggleCreate(draft, lines, on))}
          >
            <span className="font-medium text-(--color-fg)">{title}</span>
          </Check>
        </div>
      )}
      <ul className="divide-y divide-(--color-border)">
        {tasks.map(task => {
          const waits = order.get(task.line)
          return (
            <li key={task.line} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-3 py-1.5">
              <div className="min-w-0 flex-1">
                <Check checked={waits !== undefined} onChange={on => onChange(toggleCreate(draft, [task.line], on))}>
                  <TaskText task={task} faded={!waits} />
                </Check>
                {waits && <LeftOut tasks={waits.leftOut} />}
              </div>
              {waits
                ? <WaitsFor task={task} waits={waits} preview={preview} draft={draft} onChange={onChange} />
                : <span className="text-xs leading-6">Left out</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Check({ checked, mixed = false, onChange, children }: { checked: boolean; mixed?: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  const id = useId()
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => { if (box.current) box.current.indeterminate = mixed }, [mixed])
  return (
    <label htmlFor={id} className="flex items-start gap-2.5 leading-6">
      <input ref={box} id={id} type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-(--color-accent)" />
      {children}
    </label>
  )
}

const TaskText = ({ task, faded = false }: { task: ImportTask; faded?: boolean }) => (
  <span className={cn('min-w-0 break-words', faded ? 'text-(--color-fg-muted)' : 'text-(--color-fg)')}>
    <span className="mr-0.5 font-mono text-xs text-(--color-fg-subtle)">{task.number}</span> {task.text}
  </span>
)

const numbers = (tasks: readonly ImportTask[]) => tasks.map(task => task.number).join(', ')

const LeftOut = ({ tasks }: { tasks: readonly ImportTask[] }) => tasks.length > 0 && (
  <p className="pl-6.5 text-xs">Would wait for {numbers(tasks)}, which {tasks.length === 1 ? 'is' : 'are'} left out.</p>
)

const FEW = 3

interface WaitsForProps {
  task: ImportTask
  waits: Waiting
  preview: ImportPreview
  draft: ImportDraft
  onChange: (draft: ImportDraft) => void
}

function WaitsFor({ task, waits: { waitsFor }, preview, draft, onChange }: WaitsForProps) {
  const more = waitsFor.length - FEW
  const label = waitsFor.length === 0 ? 'Waits for nothing' : `Waits for ${numbers(waitsFor.slice(0, FEW))}${more > 0 ? ` and ${more} more` : ''}`
  return (
    <FilterMenu label={label} name={`${task.number}: ${label}`} className="max-w-56 font-normal">
      {() => {
        const options = possibleFirst(preview, draft, task.line).map(first => ({ value: String(first.line), label: `${first.number} ${first.text}` }))
        return options.length === 0
          ? <p className="px-2 py-1.5 text-xs text-(--color-fg-muted)">All other tasks wait for this one, or have no open issue.</p>
          : (
            <OptionList
              label="Tasks that come first" options={options} multiple selected={waitsFor.map(first => String(first.line))}
              onSelect={line => onChange(toggleFirst(preview, draft, task.line, Number(line)))}
            />
          )
      }}
    </FilterMenu>
  )
}

const DIFFERENCES: Partial<Record<ImportTask['state'], string>> = {
  rewritten: 'The text of the task changed.',
  renumbered: 'The number of the task changed.',
  unclear: 'Several tasks and issues have this text. Nothing changes here.',
}

const ANSWERS: Record<Answer, string> = { keep: 'Keep the issue', rename: 'Rename the issue', create: 'Create another issue' }

interface DifferentTaskProps {
  task: ImportTask
  preview: ImportPreview
  draft: ImportDraft
  waits: Waiting | undefined
  onChange: (draft: ImportDraft) => void
}

function DifferentTask({ task, preview, draft, waits, onChange }: DifferentTaskProps) {
  const chosen = answerOf(task, draft)
  const answers = answersFor(task)
  return (
    <li className="space-y-1.5 px-3 py-2">
      <p className="leading-6"><TaskText task={task} /></p>
      <ul className="space-y-0.5">{task.issues.map(issue => <li key={issue.id}><IssueLine issue={issue} /></li>)}</ul>
      <p className="text-xs">
        {DIFFERENCES[task.state]}
        {chosen === 'rename' && ` The issue will be called “${task.new_title}”.`}
        {task.state === 'rewritten' && !canCreate(task) && ' It is ticked in tasks.md.'}
      </p>
      {answers.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <div role="group" aria-label={`What to do with ${task.number}`} className="flex flex-wrap gap-1.5">
            {answers.map(value => (
              <Button key={value} size="xs" aria-pressed={chosen === value} onClick={() => onChange(answer(draft, task, value))}>{ANSWERS[value]}</Button>
            ))}
          </div>
          {waits && <WaitsFor task={task} waits={waits} preview={preview} draft={draft} onChange={onChange} />}
        </div>
      )}
      {waits && <LeftOut tasks={waits.leftOut} />}
    </li>
  )
}

const Rows = ({ children }: { children: ReactNode }) =>
  <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">{children}</ul>

function IssueLine({ issue }: { issue: ImportIssue }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="shrink-0 font-mono text-xs text-(--color-fg-subtle)">{issue.id}</span>
      <span className="min-w-0 flex-1 truncate" title={issue.title}>{issue.title}</span>
      <StatusPill status={issue.status} />
    </span>
  )
}

/** What an issue has that the import does not touch. */
const Details = ({ issue: { labels, waits_for } }: { issue: ImportIssue }) => (waits_for.length > 0 || labels.length > 0) && (
  <p className="mt-0.5 break-words text-xs text-(--color-fg-subtle)">
    {[waits_for.length > 0 && `Waits for ${waits_for.join(', ')}`, labels.length > 0 && labels.join(', ')].filter(Boolean).join(' · ')}
  </p>
)

const IssueRow = ({ issue }: { issue: ImportIssue }) => <li className="px-3 py-1.5"><IssueLine issue={issue} /><Details issue={issue} /></li>

const TaskLine = ({ task }: { task: ImportTask }) => <li className="px-3 py-1.5 leading-6"><TaskText task={task} /></li>

const LinkedTask = ({ task }: { task: ImportTask }) => (
  <li className="px-3 py-1.5">
    <p className="leading-6"><TaskText task={task} /></p>
    {task.issues.map(issue => <div key={issue.id}><IssueLine issue={issue} /><Details issue={issue} /></div>)}
  </li>
)

const Folded = ({ title, count, note, children }: { title: string; count: number; note: string; children: ReactNode }) => count > 0 && (
  <details>
    <summary className="cursor-pointer rounded py-0.5 text-(--color-fg)">{title} ({count.toLocaleString()})</summary>
    <p className="mt-1 mb-1.5 text-xs">{note}</p>
    <Rows>{children}</Rows>
  </details>
)

function Running({ issues }: { issues: number }) {
  const text = useRef<HTMLParagraphElement>(null)
  // The button that had the focus is gone.
  useEffect(() => { text.current?.focus() }, [])
  return (
    <div className="space-y-3 px-5 py-6 text-sm text-(--color-fg-muted)">
      <p ref={text} role="status" tabIndex={-1} className="text-(--color-fg) focus:outline-none">{issues > 0 ? `Creating ${countIssues(issues)}…` : 'Renaming…'}</p>
      <Skeleton className="h-1.5 w-full" />
      {issues > 0 && <p className="text-xs">Beads creates all of them together. A large change can take a minute or two.</p>}
    </div>
  )
}

function Result({ run: { result, entry }, onClose }: { run: ImportRun; onClose: () => void }) {
  const { undo } = useIssueChanges()
  const { openTask } = useOpenTask()
  const done = useRef<HTMLButtonElement>(null)
  useEffect(() => { done.current?.focus() }, [])
  const { epic_id: epic, epic_created, created, renamed, problems } = result
  return (
    <>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4 text-sm text-(--color-fg-muted)">
        <div role="status" className="space-y-1 text-(--color-fg)">
          {created.length > 0 && <p>Created {describeNew(epic_created, created.length)}{epic && !epic_created && ` in the epic ${epic}`}.</p>}
          {renamed.length > 0 && <p>Renamed {countIssues(renamed.length)}: {renamed.join(', ')}.</p>}
          {created.length + renamed.length === 0 && <p>Nothing was created or changed.</p>}
        </div>
        {problems.map(problem => <Notice key={problem} tone="warning" role="alert">{problem}</Notice>)}
        {entry && <p className="text-xs">You can undo this until you close BeadSpec+, as long as these issues are not changed.</p>}
      </div>
      <Dialog.Footer>
        {entry && <Button size="sm" variant="ghost" className="mr-auto" onClick={() => { onClose(); void undo(entry) }}>Undo the import</Button>}
        {epic && <Button size="sm" onClick={() => { openTask(epic); onClose() }}>View epic</Button>}
        <Button ref={done} size="sm" variant="primary" onClick={onClose}>Done</Button>
      </Dialog.Footer>
    </>
  )
}
