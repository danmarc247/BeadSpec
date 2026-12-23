import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReviewComment } from '../../bindings'
import type { ChangeReview, ChangeValidation, ReviewActions } from '../../hooks/useSpecReview'
import { cn } from '../../lib/cn'
import { nextCardView, type CardView } from '../../lib/openspec/cardViews'
import { buildFeedbackPrompt, feedbackCount } from '../../lib/openspec/feedback'
import { matchesFilter, type ReviewCapability, type ReviewFilter, type ReviewItem } from '../../lib/openspec/review'
import { REVIEW_SHORTCUTS, reviewShortcut, usesKey, type ReviewShortcut } from '../../lib/openspec/shortcuts'
import { generalIssues, issuesToShow, type ExplainedIssue } from '../../lib/openspec/validation'
import { draftId, useSpecDrafts } from '../../stores/specDrafts'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/useToast'
import { Comment } from './Comments'
import { Chip, IssueNotice, Key, Notice, ProgressBar, StateIcon } from './parts'
import { RequirementCard } from './RequirementCard'
import { VirtualList, type VirtualListHandle } from './VirtualList'

interface RequirementReviewProps {
  project: string
  review: ChangeReview
  validation: ChangeValidation
  actions: ReviewActions
  canEdit: boolean
  /** Key of the requirement to show first. */
  initial: string | undefined
  onFinish: () => void
}

type Row = { kind: 'capability'; capability: ReviewCapability } | { kind: 'item'; item: ReviewItem; index: number }

const FILTERS: { id: ReviewFilter; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'open', label: 'Open' }, { id: 'commented', label: 'Commented' },
]

const NO_ISSUES: ExplainedIssue[] = []

/** Rough height of a card before it is measured. */
const estimateCard = ({ requirement, comments }: ReviewItem) =>
  170 + requirement.rule.length / 3 + requirement.scenarios.reduce((sum, s) => sum + 44 + s.lines.length * 28, 0) + comments.length * 80

export function RequirementReview({ project, review, validation, actions, canEdit, initial, onFinish }: RequirementReviewProps) {
  const { items, change, source, orphans, progress, questions } = review
  const { toast } = useToast()
  const [filter, setFilter] = useState<ReviewFilter>('all')
  const [selectedKey, setSelectedKey] = useState<string | undefined>(() =>
    initial ?? (items.find(item => item.state !== 'accepted') ?? items[0])?.key)
  const [views, setViews] = useState<Record<string, CardView>>({})
  const cards = useRef<VirtualListHandle>(null)
  const outline = useRef<VirtualListHandle>(null)

  const shown = useMemo(() => items.filter(item => matchesFilter(item, filter)), [items, filter])
  const selectedIndex = Math.max(0, shown.findIndex(item => item.key === selectedKey))
  const selected = shown[selectedIndex] as ReviewItem | undefined

  const rows = useMemo(() => {
    const result: Row[] = []
    shown.forEach((item, index) => {
      if (item.capability !== shown[index - 1]?.capability) {
        result.push({ kind: 'capability', capability: change!.capabilities.find(c => c.id === item.capability)! })
      }
      result.push({ kind: 'item', item, index })
    })
    return result
  }, [shown, change])
  const accepted = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { capability, state } of items) counts.set(capability, (counts.get(capability) ?? 0) + (state === 'accepted' ? 1 : 0))
    return counts
  }, [items])
  const otherIssues = useMemo(
    () => (change ? generalIssues(change.capabilities, validation.issues) : []), [change, validation.issues])

  const issuesByKey = useMemo(
    () => new Map(items.map(item => [item.key, issuesToShow(item, validation.issues)])), [items, validation.issues])

  const show = useCallback((key: string, align: 'start' | 'auto' = 'start') => {
    setSelectedKey(key)
    const index = shown.findIndex(item => item.key === key)
    if (index >= 0) cards.current?.scrollTo(index, align)
  }, [shown])

  useEffect(() => {
    const row = rows.findIndex(r => r.kind === 'item' && r.item.key === selected?.key)
    // Keep the capability in view above its first requirement.
    if (row >= 0) outline.current?.scrollTo(rows[row - 1]?.kind === 'capability' ? row - 1 : row)
  }, [rows, selected?.key])

  const onAccept = useCallback((item: ReviewItem) => {
    actions.accept(item)
    setSelectedKey(item.key)
  }, [actions])
  const openDraft = useCallback((item: ReviewItem, target: { kind: 'edit' } | { kind: 'comment'; scenario: string | null }) => {
    const id = draftId(project, source!.change, item.key, target)
    const { drafts, setDraft } = useSpecDrafts.getState()
    setSelectedKey(item.key)
    if (!(id in drafts)) {
      const { text } = item.requirement
      setDraft(id, target.kind === 'edit' ? { text: text.trimEnd(), base: text } : { text: '' })
    }
  }, [project, source])
  const onComment = useCallback((item: ReviewItem, scenario: string | null) => openDraft(item, { kind: 'comment', scenario }), [openDraft])
  const onEdit = useCallback((item: ReviewItem) => openDraft(item, { kind: 'edit' }), [openDraft])
  const onView = useCallback((key: string, view: CardView) => setViews(old => ({ ...old, [key]: view })), [])

  const run: Record<ReviewShortcut, () => void> = {
    next: () => { if (shown[selectedIndex + 1]) show(shown[selectedIndex + 1].key) },
    previous: () => { if (shown[selectedIndex - 1]) show(shown[selectedIndex - 1].key) },
    accept: () => {
      if (!selected) return
      // Never accept something that is not on screen.
      if (!cards.current?.isVisible(selectedIndex)) return show(selected.key)
      actions.accept(selected)
      const next = shown.slice(selectedIndex + 1).find(item => item.state !== 'accepted')
        ?? shown.slice(0, selectedIndex).find(item => item.state !== 'accepted')
      if (next) show(next.key)
    },
    undo: () => {
      const key = actions.undo()
      if (key) {
        if (!shown.some(item => item.key === key)) setFilter('all')
        show(key)
      } else if (selected?.state === 'accepted') actions.withdraw(selected)
    },
    comment: () => { if (selected) { show(selected.key, 'auto'); onComment(selected, null) } },
    edit: () => { if (selected && canEdit) { show(selected.key); onEdit(selected) } },
    view: () => { if (selected) onView(selected.key, nextCardView(selected, views[selected.key])) },
    filter: () => setFilter(FILTERS[(FILTERS.findIndex(option => option.id === filter) + 1) % FILTERS.length].id),
  }
  const latest = useRef(run)
  useEffect(() => { latest.current = run })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const shortcut = reviewShortcut(event)
      if (!shortcut || usesKey(event.target, event.key) || document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      latest.current[shortcut]()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  if (!change || !source) return null
  const comments = feedbackCount({ items, orphans })
  const copyFeedback = async () => {
    const prompt = buildFeedbackPrompt({ change, items, orphans, questions: questions.filter(q => q.answer === null) })
    try {
      await navigator.clipboard.writeText(prompt)
      toast(`Copied ${comments} ${comments === 1 ? 'comment' : 'comments'} as a prompt. Paste it into your coding agent.`)
    } catch (reason) {
      toast(`Could not copy: ${String(reason)}`)
    }
  }
  const counts: Record<ReviewFilter, number> = {
    all: items.length,
    open: progress.total - progress.accepted,
    commented: items.filter(item => item.openComments > 0).length,
  }

  if (items.length === 0) {
    return (
      <div className="space-y-3 overflow-y-auto p-6">
        <EmptyState
          icon={<Icon name="ListChecks" size="lg" />}
          title="No requirements to review"
          description="This change has no spec with added, changed or removed requirements yet."
        />
        <FileProblems capabilities={change.capabilities} />
        <Orphans orphans={orphans} actions={actions} />
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-(--color-border) px-5 py-2.5">
        <div className="flex min-w-52 items-center gap-3">
          <ProgressBar value={progress.accepted} max={progress.total} label="Accepted requirements" className="w-28" />
          <span role="status" className="text-sm text-(--color-fg)">{progress.accepted} of {progress.total} accepted</span>
        </div>
        <div role="group" aria-label="Show" className="flex rounded-md border border-(--color-border) p-0.5">
          {FILTERS.map(({ id, label }) => (
            <Button
              key={id} variant="ghost" size="xs" aria-pressed={filter === id} onClick={() => setFilter(id)}
              className={cn('h-6 border-0 px-2', filter === id && 'bg-(--color-surface-hi) text-(--color-fg)')}
            >
              {label} <span className="tabular-nums text-(--color-fg-subtle)">{counts[id]}</span>
            </Button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {progress.accepted === progress.total && (
            <Button size="xs" variant="primary" onClick={onFinish} trailingIcon={<Icon name="ArrowRight" size="sm" />}>See next step</Button>
          )}
          <Button size="xs" disabled={comments === 0} onClick={() => void copyFeedback()} leadingIcon={<Icon name="ClipboardCopy" size="sm" />}>
            Copy feedback{comments > 0 && ` (${comments})`}
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <nav aria-label="Outline" className="hidden w-72 flex-shrink-0 border-r border-(--color-border) lg:block">
          <VirtualList
            ref={outline}
            label="Outline"
            className="h-full"
            itemClassName="px-2"
            count={rows.length}
            estimate={index => (rows[index].kind === 'capability' ? 44 : 30)}
            itemKey={index => {
              const row = rows[index]
              return row.kind === 'capability' ? row.capability.id : row.item.key
            }}
            render={index => {
              const row = rows[index]
              if (row.kind === 'capability') {
                const { id, isNew, requirements } = row.capability
                return (
                  <div className="flex items-center gap-2 px-2 pb-1 pt-3">
                    <span className="min-w-0 truncate font-mono text-xs font-medium text-(--color-fg)">{id}</span>
                    <Chip tone={isNew ? 'success' : 'info'}>{isNew ? 'New' : 'Changed'}</Chip>
                    <span className="ml-auto text-xs tabular-nums text-(--color-fg-subtle)">{accepted.get(id)}/{requirements.length}</span>
                  </div>
                )
              }
              const { key, state, requirement, openComments, warning } = row.item
              const hasProblem = !!warning || !!issuesByKey.get(key)?.some(issue => issue.level === 'error')
              const isSelected = key === selected?.key
              return (
                <Button
                  variant="ghost" size="xs" aria-current={isSelected || undefined} onClick={() => show(key)}
                  className={cn('w-full justify-start gap-2 border-0 text-left font-normal', isSelected && 'bg-(--color-surface-hi) text-(--color-fg)')}
                >
                  <StateIcon state={state} className="h-3.5 w-3.5" />
                  <span className={cn('min-w-0 flex-1 truncate', requirement.operation === 'removed' && 'line-through')}>{requirement.name}</span>
                  {hasProblem && <Icon name="TriangleAlert" role="img" aria-label="Has a problem" size="sm" className="flex-shrink-0 text-(--color-warning)" />}
                  {openComments > 0 && (
                    <span className="flex items-center gap-0.5 text-(--color-fg-subtle)" aria-label={`${openComments} open comments`}>
                      <Icon name="MessageSquare" size="sm" className="h-3 w-3" />{openComments}
                    </span>
                  )}
                </Button>
              )
            }}
          />
        </nav>

        <div className="flex min-w-0 flex-1 flex-col">
          {(otherIssues.length > 0 || orphans.length > 0 || change.capabilities.some(c => c.problems.length > 0)) && (
            <details className="flex-shrink-0 border-b border-(--color-border) px-5 py-2 text-sm">
              <summary className="cursor-pointer text-(--color-fg-muted)">Notes on the whole change</summary>
              <div className="max-h-64 space-y-2 overflow-y-auto py-2">
                {otherIssues.map((issue, i) => <IssueNotice key={i} issue={issue} />)}
                <FileProblems capabilities={change.capabilities} />
                <Orphans orphans={orphans} actions={actions} />
              </div>
            </details>
          )}
          {shown.length === 0 ? (
            <EmptyState
              icon={<Icon name={filter === 'open' ? 'CircleCheck' : 'MessageSquare'} size="lg" />}
              title={filter === 'open' ? 'You accepted every requirement' : 'No open comments'}
              action={<Button size="sm" onClick={() => setFilter('all')}>Show all</Button>}
            />
          ) : (
            <VirtualList
              ref={cards}
              initialIndex={selectedIndex}
              label="Requirements"
              className="min-h-0 flex-1"
              itemClassName="px-5"
              gap={16}
              count={shown.length}
              estimate={index => estimateCard(shown[index])}
              itemKey={index => shown[index].key}
              render={index => {
                const item = shown[index]
                return (
                  <div className="mx-auto max-w-3xl">
                    <RequirementCard
                      project={project} source={source} item={item} issues={issuesByKey.get(item.key) ?? NO_ISSUES}
                      isSelected={item.key === selected?.key} canEdit={canEdit} view={views[item.key]} onView={onView}
                      onSelect={setSelectedKey} onAccept={onAccept} onComment={onComment} onEdit={onEdit} actions={actions}
                    />
                  </div>
                )
              }}
            />
          )}
        </div>
      </div>

      <div role="note" aria-label="Keyboard shortcuts" className="flex flex-shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-(--color-border) px-5 py-2 text-xs text-(--color-fg-muted)">
        {REVIEW_SHORTCUTS.filter(({ id }) => id !== 'edit' || canEdit).map(({ id, keys, label }) => (
          <span key={id} className="flex items-center gap-1.5">{keys.map(key => <Key key={key}>{key}</Key>)} {label}</span>
        ))}
      </div>
    </div>
  )
}

function FileProblems({ capabilities }: { capabilities: ReviewCapability[] }) {
  return capabilities.flatMap(({ path, problems }) => problems.map(({ line, message }) => (
    <Notice key={`${path}:${line}`} tone="warning">
      {message} <span className="font-mono text-xs text-(--color-fg-muted)">{path}, line {line + 1}</span>
    </Notice>
  )))
}

function Orphans({ orphans, actions }: { orphans: ReviewComment[]; actions: ReviewActions }) {
  if (orphans.length === 0) return null
  return (
    <div className="space-y-2">
      <p className="text-(--color-fg-muted)">Comments on requirements that are no longer in the change:</p>
      {orphans.map(comment => (
        <div key={comment.id}>
          <p className="mb-1 text-xs text-(--color-fg-subtle)">{comment.requirement.split('\n')[1]}</p>
          <Comment comment={comment} actions={actions} namesExample />
        </div>
      ))}
    </div>
  )
}
