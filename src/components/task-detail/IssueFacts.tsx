import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { IssueChange, TaskDetail, TaskLink, TaskSummary } from '../../bindings'
import { useIssueChanges } from '../../hooks/useIssueChanges'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { getTaskSummaries } from '../../ipc'
import { cn } from '../../lib/cn'
import { dueLong, isOverdue } from '../../lib/dueDate'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { errorMessage } from '../../lib/errorMessage'
import { formatUntil } from '../../lib/format/date'
import { dayAfter, dueChoices, putOffChoices, type NamedDay } from '../../lib/issueChanges'
import { FIELD_LABELS, formatEstimate, TEXT_FIELDS, webAddress, type TextField } from '../../lib/issueFields'
import { linkGroups } from '../../lib/linkNames'
import { statusLabel } from '../../lib/status'
import { DayChoices } from '../shared/DayChoices'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Menu, MenuItem, MenuSeparator } from '../ui/Menu'
import { Popover } from '../ui/Popover'
import { useToast } from '../../stores/toasts'
import { ValueConflict } from './FieldConflict'
import { isTyping, LineInput } from './LineInput'
import { TaskPickerModal } from './TaskPickerModal'
import { useFieldDraft } from './useFieldDraft'

/** Links of one kind to show. The tab with the dependencies has all of them. */
const MAX_LINKS = 4
/** How long the focus is looked after when a choice was closed. */
const ROW_GONE_MS = 3000
/** The menu gives the focus back when it closes. What it opens has to come after that. */
const AFTER_MENU_MS = 50

type Day = 'due' | 'put_off'
type LinkChoice = keyof typeof LINK_CHOICES

/** Other kinds of links close an issue or come from the menu of the issue. */
const LINK_CHOICES = {
  waits: { name: 'Waits for', title: 'Choose the issue that has to be done first', link: (id: string): TaskLink => ({ id, kind: 'blocks', outgoing: true }) },
  needed: { name: 'Needed by', title: 'Choose the issue that waits for this one', link: (id: string): TaskLink => ({ id, kind: 'blocks', outgoing: false }) },
  found: { name: 'Found during', title: 'Choose the issue during which this one was found', link: (id: string): TaskLink => ({ id, kind: 'discovered-from', outgoing: true }) },
} as const

interface Props {
  task: TaskDetail
  project: string
  /** Starts a text that has a section of its own below. */
  onWrite: (field: TextField) => void
  onShowLinks: () => void
}

/** Dates, estimate, reference and links of an issue. Only what is filled in has a row; the rest is in one menu. */
export function IssueFacts({ task, project, onWrite, onShowLinks }: Props) {
  const { apply } = useIssueChanges()
  const { openTask } = useOpenTask()
  const isViewOnly = useIsViewOnly(project)
  const { toast } = useToast()
  const due = useFieldDraft(task, project, 'due')
  const estimate = useFieldDraft(task, project, 'estimate')
  const reference = useFieldDraft(task, project, 'external_ref')
  const parent = useFieldDraft(task, project, 'parent')
  const [openDay, setOpenDay] = useState<Day | null>(null)
  const [picking, setPicking] = useState<'parent' | LinkChoice | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const hadOverlay = useRef(false)
  const closedAt = useRef(-Infinity)

  const groups = linkGroups(task.links)
  const shownIds = [...new Set([...(task.parent ? [task.parent] : []), ...groups.flatMap(({ links }) => links.slice(0, MAX_LINKS).map(({ id }) => id))])]
  const { data: summaries } = useQuery({
    queryKey: ['task-summaries', project, ...shownIds],
    queryFn: async () => new Map((await getTaskSummaries(project, shownIds)).tasks.map(summary => [summary.id, summary])),
    enabled: shownIds.length > 0 && !!project,
    placeholderData: previous => previous,
    staleTime: 30_000,
  })

  const hasOverlay = openDay !== null || picking !== null
  useEffect(() => {
    if (!hasOverlay && hadOverlay.current) closedAt.current = performance.now()
    hadOverlay.current = hasOverlay
  }, [hasOverlay])
  useEffect(() => {
    if (hasOverlay || performance.now() - closedAt.current > ROW_GONE_MS) return
    // The row that the choice was opened from can go now, or when the change is saved.
    const timer = setTimeout(() => { if (document.activeElement === document.body) addButton.current?.focus() })
    return () => clearTimeout(timer)
  }, [hasOverlay, task])

  const change = (wanted: IssueChange) => void apply(project, [task], wanted)
  const setDue = (value: string | null) => { setOpenDay(null); change({ kind: 'edit', field: 'due', value }) }
  const putOff = (until: string | null) => { setOpenDay(null); change({ kind: 'put_off', until }) }
  const setParent = (value: string | null) => change({ kind: 'edit', field: 'parent', value })
  const fromMenu = (open: () => void) => () => setTimeout(open, AFTER_MENU_MS)
  const startLine = (start: () => void) => fromMenu(() => {
    (document.activeElement as HTMLElement | null)?.blur()
    start()
  })
  const open = (id: string) => openTask(id, { from: task.id })
  const openPage = (url: string) => { openUrl(url).catch(error => toast(`Could not open the link: ${errorMessage(error)}`)) }

  const isClosed = task.status === 'closed'
  const overdue = isOverdue(task)
  const page = webAddress(reference.current)
  const emptyTexts = TEXT_FIELDS.filter(field => field !== 'description' && !task[field])

  const rows = [
    (task.due_at || due.conflict || openDay === 'due') && (
      <Fact key="due" name={FIELD_LABELS.due}>
        {due.conflict && <ValueConflict field="due" editing={due} />}
        <DayButton
          name={FIELD_LABELS.due} value={task.due_at && (isClosed ? formatUntil(task.due_at) : dueLong(task.due_at))} isUrgent={overdue}
          disabled={isViewOnly}
          open={!isViewOnly && openDay === 'due'} onOpenChange={isOpen => { if (!isViewOnly) setOpenDay(isOpen ? 'due' : null) }}
          choices={dueChoices} confirm="Set" remove={task.due_at ? { label: 'Remove the due date', onRemove: () => setDue(null) } : undefined}
          onChoose={setDue}
        />
      </Fact>
    ),
    !isClosed && (task.defer_until || openDay === 'put_off') && (
      <Fact key="put_off" name="Put off until">
        <DayButton
          name="Put off until" value={task.defer_until && formatUntil(task.defer_until)}
          disabled={isViewOnly}
          open={!isViewOnly && openDay === 'put_off'} onOpenChange={isOpen => { if (!isViewOnly) setOpenDay(isOpen ? 'put_off' : null) }}
          choices={putOffChoices} min={dayAfter(new Date(), 1)} confirm="Put off"
          remove={task.defer_until ? { label: 'Bring back now', onRemove: () => putOff(null) } : undefined}
          note="For all people and agents. After that it is ready work again."
          onChoose={putOff}
        />
      </Fact>
    ),
    (estimate.current || estimate.draft) && (
      <Fact key="estimate" name={FIELD_LABELS.estimate}>
        {!isViewOnly && isTyping(estimate)
          ? <LineInput field="estimate" editing={estimate} placeholder="1h 30m" className="w-full max-w-80 text-sm" />
          : <ValueButton name={FIELD_LABELS.estimate} disabled={isViewOnly} onClick={estimate.start}>{estimate.draft?.text ?? formatEstimate(Number(estimate.current))}</ValueButton>}
      </Fact>
    ),
    (reference.current || reference.draft) && (
      <Fact key="reference" name={FIELD_LABELS.external_ref}>
        {!isViewOnly && isTyping(reference)
          ? <LineInput field="external_ref" editing={reference} placeholder="gh-9, or a web address" className="w-full max-w-lg text-sm" />
          : (
            <>
              <ValueButton name={FIELD_LABELS.external_ref} disabled={isViewOnly} onClick={reference.start}>{reference.draft?.text ?? reference.current}</ValueButton>
              {page && (
                <IconButton size="sm" label="Open in the browser" onClick={() => openPage(page)}><Icon name="ExternalLink" size="sm" /></IconButton>
              )}
            </>
          )}
      </Fact>
    ),
    (task.parent || parent.conflict) && (
      <Fact key="parent" name={FIELD_LABELS.parent}>
        {parent.conflict && <ValueConflict field="parent" editing={parent} />}
        {task.parent && (
          <LinkedIssue id={task.parent} summary={summaries?.get(task.parent)} onOpen={open} readOnly={isViewOnly} removeLabel={`Take it out of ${task.parent}`} onRemove={() => setParent(null)}>
            {!isViewOnly && <IconButton size="sm" label="Choose another parent" onClick={() => setPicking('parent')} className={QUIET}><Icon name="Pencil" size="sm" /></IconButton>}
          </LinkedIssue>
        )}
      </Fact>
    ),
    ...groups.map(({ name, links }) => (
      <Fact key={name} name={name}>
        <ul className="flex min-w-0 flex-1 flex-col">
          {links.slice(0, MAX_LINKS).map(link => (
            <li key={link.id}>
              <LinkedIssue
                id={link.id} summary={summaries?.get(link.id)} onOpen={open} readOnly={isViewOnly}
                removeLabel={`Remove the link to ${link.id}`} onRemove={() => change({ kind: 'remove_link', link })}
              />
            </li>
          ))}
          {links.length > MAX_LINKS && (
            <li><Button variant="link" size="xs" className="px-1.5" onClick={onShowLinks}>{links.length - MAX_LINKS} more</Button></li>
          )}
        </ul>
      </Fact>
    )),
  ].filter(Boolean)

  return (
    <div data-tour="issue-fields" className="mb-5">
      {rows.length > 0 && <dl className="mb-1 grid grid-cols-[minmax(5.5rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-0.5">{rows}</dl>}
      <Menu
        open={!isViewOnly && menuOpen}
        onOpenChange={next => { if (!isViewOnly) setMenuOpen(next) }}
        label="Add to this issue"
        trigger={(
          <Button
            ref={addButton} variant="ghost" size="xs" className="-ml-2"
            disabled={isViewOnly}
            title={isViewOnly ? viewOnlyExplanation() : undefined}
            leadingIcon={<Icon name="Plus" size="sm" />}
          >
            Add a field
          </Button>
        )}
      >
        {!task.due_at && <MenuItem icon="CalendarClock" onSelect={fromMenu(() => setOpenDay('due'))}>Due date</MenuItem>}
        {!task.defer_until && !isClosed && <MenuItem icon="Pause" onSelect={fromMenu(() => setOpenDay('put_off'))}>Put off until</MenuItem>}
        {!estimate.current && !estimate.draft && <MenuItem icon="Clock" onSelect={startLine(estimate.start)}>Estimate</MenuItem>}
        {!reference.current && !reference.draft && <MenuItem icon="ExternalLink" onSelect={startLine(reference.start)}>Reference</MenuItem>}
        {emptyTexts.length > 0 && <MenuSeparator />}
        {emptyTexts.map(field => <MenuItem key={field} icon="FileText" onSelect={fromMenu(() => onWrite(field))}>{FIELD_LABELS[field]}</MenuItem>)}
        <MenuSeparator />
        {!task.parent && <MenuItem icon="Network" onSelect={fromMenu(() => setPicking('parent'))}>{FIELD_LABELS.parent}</MenuItem>}
        {(Object.keys(LINK_CHOICES) as LinkChoice[]).map(choice => (
          <MenuItem key={choice} icon="Link2" onSelect={fromMenu(() => setPicking(choice))}>{LINK_CHOICES[choice].name}</MenuItem>
        ))}
      </Menu>
      {picking && (
        <TaskPickerModal
          title={picking === 'parent' ? 'Choose the issue that this one is part of' : LINK_CHOICES[picking].title}
          not={task.id}
          onClose={() => setPicking(null)}
          onSelect={({ id }) => {
            setPicking(null)
            if (picking === 'parent') setParent(id)
            else change({ kind: 'add_link', link: LINK_CHOICES[picking].link(id) })
          }}
        />
      )}
    </div>
  )
}

/** Shown on the row under the pointer or with the focus, and always where there is no pointer. */
const QUIET = 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100'

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="pt-1 text-xs text-(--color-fg-muted)">{name}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-x-1 text-sm">{children}</dd>
    </div>
  )
}

function ValueButton({ name, isUrgent = false, disabled = false, children, ...props }: { name: string; isUrgent?: boolean; disabled?: boolean; children: string; onClick?: () => void }) {
  return (
    <Button
      variant="ghost" size="xs" disabled={disabled} title={disabled ? viewOnlyExplanation() : undefined} aria-label={`${name}: ${children}. Change`} {...props}
      className={cn('h-auto min-h-6 max-w-full justify-start border-0 px-1.5 text-left text-sm font-normal whitespace-normal text-(--color-fg) [overflow-wrap:anywhere]', isUrgent && 'text-(--color-warning-fg)')}
      leadingIcon={isUrgent ? <Icon name="TriangleAlert" size="sm" className="shrink-0" /> : undefined}
    >
      {children}
    </Button>
  )
}

interface DayButtonProps {
  name: string
  value: string | null
  isUrgent?: boolean
  disabled?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  choices: (now: Date) => NamedDay[]
  min?: string
  confirm: string
  remove?: { label: string; onRemove: () => void }
  note?: string
  onChoose: (day: string) => void
}

function DayButton({ name, value, isUrgent, disabled = false, open, onOpenChange, ...choices }: DayButtonProps) {
  return (
    <Popover.Root open={!disabled && open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost" size="xs" disabled={disabled} title={disabled ? viewOnlyExplanation() : undefined} aria-label={value ? `${name}: ${value}. Change` : `${name}: choose a day`}
          className={cn('h-auto min-h-6 max-w-full justify-start border-0 px-1.5 text-left text-sm font-normal whitespace-normal text-(--color-fg)', isUrgent && 'text-(--color-warning-fg)')}
          leadingIcon={isUrgent ? <Icon name="TriangleAlert" size="sm" className="shrink-0" /> : undefined}
        >
          {value ?? 'Choose a day'}
        </Button>
      </Popover.Trigger>
      {!disabled && open && <DayChoices label={name} align="start" {...choices} />}
    </Popover.Root>
  )
}

interface LinkedIssueProps {
  id: string
  /** Undefined for an issue that is not in this project, or not loaded yet. */
  summary: TaskSummary | undefined
  onOpen: (id: string) => void
  readOnly?: boolean
  removeLabel: string
  onRemove: () => void
  children?: ReactNode
}

function LinkedIssue({ id, summary, onOpen, readOnly = false, removeLabel, onRemove, children }: LinkedIssueProps) {
  return (
    <span className="group flex min-h-6 min-w-0 items-center gap-x-1">
      {summary ? (
        <Button variant="ghost" size="xs" title={`${id}: ${summary.title}`} onClick={() => onOpen(id)} className="h-auto min-h-6 min-w-0 shrink justify-start border-0 px-1.5 text-sm font-normal text-(--color-fg)">
          <span className="truncate">{summary.title}</span>
        </Button>
      ) : <span className="px-1.5 font-mono text-xs text-(--color-fg-muted)">{id}</span>}
      {summary && <span className="shrink-0 text-xs text-(--color-fg-subtle)">{statusLabel(summary.status)}</span>}
      {children}
      {!readOnly && <IconButton size="sm" label={removeLabel} onClick={onRemove} className={QUIET}><Icon name="X" size="sm" /></IconButton>}
    </span>
  )
}
