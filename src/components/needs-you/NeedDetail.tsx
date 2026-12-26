import type { ReactNode, Ref } from 'react'
import { useSetAppState } from '../../contexts/HashStateContext'
import { viewOnlyExplanation } from '../../lib/projectGovernance'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useIssueCosts } from '../../hooks/useWorkCosts'
import { formatWorkCostBadge, formatWorkCostDetail } from '../../lib/workCosts'
import type { NeedItem } from '../../lib/needs-you/items'
import { ACTION_LABELS, holdsText, reasonOf, sinceText } from '../../lib/needs-you/words'
import { formatAbsolute } from '../../lib/format/date'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useTextDraft } from '../../stores/textDrafts'
import { MarkdownView } from '../markdown/MarkdownView'
import { DueNote } from '../shared/DueNote'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { PriorityChip } from '../ui/PriorityChip'
import { CityMessageDetail, CityProblemDetail, SessionDetail } from './CityDetails'
import { IssueDetail } from './IssueDetails'
import { lookOf } from './look'
import { QuestionDetail } from './QuestionDetail'
import { draftKey, type NeedActions } from './useNeedActions'

export interface DetailProps<T extends NeedItem = NeedItem> {
  item: T
  project: string
  actions: NeedActions
}

/** One item in full, with what can be done about it. */
export function NeedDetail({ item, project, actions, isGone, headingRef }: DetailProps & { isGone: boolean; headingRef: Ref<HTMLHeadingElement> }) {
  const { icon, color } = lookOf(item)
  const waited = sinceText(item)
  const holds = holdsText(item.holds)
  const issue = 'issue' in item ? item.issue : item.kind === 'reply' ? item.reply : null
  const assignee = 'issue' in item ? item.issue.assignee : null
  const costByIssue = useIssueCosts(project)
  const itemCost = item.issueId ? costByIssue.get(item.issueId) : undefined

  return (
    <article aria-labelledby="needs-you-title" data-tour="needs-you-detail" data-tour-item={item.issueId ?? item.key} className="flex h-full min-h-0 flex-col">
      <header className="shrink-0 border-b border-(--color-border) px-(--space-page-x) py-(--space-page-y)">
        <p className="flex items-center gap-(--space-inline) text-xs text-(--color-fg-muted)">
          <Icon name={icon} size="sm" className={`shrink-0 ${color}`} />
          <span><span className="font-medium text-(--color-fg)">{ACTION_LABELS[item.action].title}</span> · {reasonOf(item)}</span>
        </p>
        <h2 id="needs-you-title" ref={headingRef} tabIndex={-1} className="mt-2 text-lg font-semibold text-(--color-fg) [overflow-wrap:anywhere] outline-none">
          {item.title}
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-(--color-fg-muted)">
          {issue && <PriorityChip value={issue.priority} />}
          {item.issueId && <span className="font-mono">{item.issueId}</span>}
          {assignee && <span>Assigned to {assignee}</span>}
          {waited && item.since && <time dateTime={item.since} title={formatAbsolute(item.since, { includeTime: true })}>{waited}</time>}
          {'issue' in item && item.kind !== 'overdue' && <DueNote status={item.issue.status} dueAt={item.issue.due_at} />}
          {holds && <span className="font-medium text-(--color-fg)">{holds}</span>}
          {itemCost && (
            <span
              title={formatWorkCostDetail(itemCost)}
              className="inline-flex items-center gap-1 rounded-sm border border-(--color-border) bg-(--color-surface-hi) px-2 py-0.5 font-mono text-2xs text-(--color-fg-muted) tabular-nums"
            >
              <Icon name="Gauge" size="sm" />
              <span>{formatWorkCostBadge(itemCost)} invested</span>
            </span>
          )}
        </div>
      </header>
      {isGone ? <Gone item={item} project={project} /> : <Actions key={item.key} item={item} project={project} actions={actions} />}
    </article>
  )
}

function Actions({ item, project, actions }: DetailProps) {
  switch (item.kind) {
    case 'question': return <QuestionDetail item={item} project={project} actions={actions} />
    case 'session': return <SessionDetail item={item} project={project} actions={actions} />
    case 'mail': return <CityMessageDetail item={item} project={project} actions={actions} />
    case 'failed':
    case 'stuck': return <CityProblemDetail item={item} project={project} actions={actions} />
    case 'plan': return <PlanDetail item={item} project={project} actions={actions} />
    default: return <IssueDetail item={item} project={project} actions={actions} />
  }
}

/** The text of an item scrolls; what to do about it stays in view. */
export function DetailLayout({ children, footer }: { children: ReactNode; footer: ReactNode }) {
  return (
    <>
      {/* It can hold text only, and must scroll with the keyboard too. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div tabIndex={0} role="region" aria-label="Details" className="flex min-h-0 flex-1 flex-col gap-(--space-section) overflow-y-auto px-(--space-page-x) py-(--space-page-y) text-sm text-(--color-fg) -outline-offset-2">{children}</div>
      <footer data-tour="needs-you-actions" className="max-h-[65%] shrink-0 space-y-3 overflow-y-auto border-t border-(--color-border) px-(--space-page-x) py-3">{footer}</footer>
    </>
  )
}

export function ActionError({ actions, itemKey }: { actions: NeedActions; itemKey: string }) {
  const error = actions.errorOf(itemKey)
  if (!error) return null
  return (
    <p role="alert" className="flex items-start gap-(--space-inline) text-xs text-(--color-danger-fg)">
      <Icon name="CircleX" size="sm" className="mt-0.5 shrink-0 text-(--color-danger)" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{error}</span>
    </p>
  )
}

/** In place of the text box and the buttons that write. */
export function ViewOnlyNote() {
  return <p className="text-xs text-(--color-fg-muted)">{viewOnlyExplanation()}</p>
}

export function OpenIssueButton({ id }: { id: string }) {
  const { openTask } = useOpenTask()
  return <Button variant="ghost" onClick={() => openTask(id)} trailingIcon={<Icon name="ArrowRight" size="sm" />}>Open issue</Button>
}

/** Answered, closed or solved by somebody else while it was open here. */
function Gone({ item, project }: { item: NeedItem; project: string }) {
  const [draft, setDraft] = useTextDraft(draftKey(project, item.issueId ?? item.key))
  return (
    <DetailLayout footer={
      <div className="flex flex-wrap items-center gap-2">
        {draft && <Button onClick={() => { setDraft(''); document.getElementById('needs-you-title')?.focus() }}>Discard my text</Button>}
        {item.issueId && <OpenIssueButton id={item.issueId} />}
      </div>
    }>
      <p role="status">This does not wait for you any more. It was answered, closed or changed in the meantime.</p>
      {draft && (
        <div>
          <p className="mb-1 text-xs font-medium text-(--color-fg-muted)">Your unsent text</p>
          <p className="select-text whitespace-pre-wrap rounded-md border border-transparent bg-(--color-bg) px-3 py-2">{draft}</p>
        </div>
      )}
      {item.kind === 'question' && item.issue.text && <MarkdownView source={item.issue.text} project={project} />}
    </DetailLayout>
  )
}

function PlanDetail({ item, actions }: DetailProps<NeedItem & { kind: 'plan' }>) {
  const setState = useSetAppState()
  const isManager = useModuleSettingsStore(s => s.role === 'manager')
  return (
    <DetailLayout footer={
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => setState({ view: 'changes', openspec: { change: item.plan.info.name } })}>Open the plan</Button>
        <Button variant="ghost" onClick={() => actions.hide(item, 'Hidden until the plan changes.')}>Leave it for now</Button>
      </div>
    }>
      {isManager ? (
        <p>Every task of this plan is done, but the plan itself is not closed yet. Open it to see whether anything is missing.</p>
      ) : (
        <>
          <p>Every task of this plan is ticked off. Archiving it moves its requirements into the project’s specifications and takes it out of the list of open plans.</p>
          <p className="text-(--color-fg-muted)">Open the plan to look it over and archive it there.</p>
        </>
      )}
    </DetailLayout>
  )
}
