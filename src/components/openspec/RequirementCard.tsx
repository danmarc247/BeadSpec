import { memo, useMemo } from 'react'
import type { ChangeSource } from '../../bindings'
import type { ReviewActions } from '../../hooks/useSpecReview'
import { cn } from '../../lib/cn'
import { formatRelative } from '../../lib/format/date'
import { cardContent, cardViews, cardViewLabel, type CardView } from '../../lib/openspec/cardViews'
import type { ReviewItem } from '../../lib/openspec/review'
import type { ExplainedIssue } from '../../lib/openspec/validation'
import { draftId, useSpecDrafts } from '../../stores/specDrafts'
import { OpenInEditor } from '../editor/OpenInEditor'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Comments } from './Comments'
import { Chip, IssueNotice, Notice, OperationChip, StateIcon } from './parts'
import { RequirementEditor } from './RequirementEditor'
import { RequirementText } from './SpecText'

interface RequirementCardProps {
  project: string
  source: ChangeSource
  item: ReviewItem
  issues: ExplainedIssue[]
  isSelected: boolean
  canEdit: boolean
  view: CardView | undefined
  onView: (key: string, view: CardView) => void
  onSelect: (key: string) => void
  onAccept: (item: ReviewItem) => void
  onComment: (item: ReviewItem, scenario: string | null) => void
  onEdit: (item: ReviewItem) => void
  actions: ReviewActions
}

export const RequirementCard = memo(function RequirementCard({
  project, source, item, issues, isSelected, canEdit, view: chosen, onView, onSelect, onAccept, onComment, onEdit, actions,
}: RequirementCardProps) {
  const { requirement, state, acceptance, comments } = item
  const views = cardViews(item)
  const view = chosen && views.includes(chosen) ? chosen : views[0]
  const content = useMemo(() => cardContent(item, view), [item, view])
  const isEditing = useSpecDrafts(drafts => draftId(project, source.change, item.key, { kind: 'edit' }) in drafts.drafts)
  const titleId = `requirement-${item.key.replace(/\s/g, '-')}`
  const examples = new Set(content.view.scenarios.map(scenario => scenario.name))
  const commentsOn = (scenario: string | null) => comments.filter(comment => comment.scenario === scenario)
  // Comments on an example that was renamed or removed move to the requirement.
  const strayComments = comments.filter(comment => comment.scenario !== null && !examples.has(comment.scenario))
  const thread = { project, change: source.change, requirement: item.key, actions }

  return (
    // The keyboard selects cards with the shortcuts of the review, so this needs no key handler.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <article
      data-tour="openspec-requirement"
      data-tour-item={requirement.name}
      aria-labelledby={titleId}
      aria-current={isSelected || undefined}
      onClick={() => onSelect(item.key)}
      className={cn(
        '@container rounded-lg border bg-(--color-surface) transition-shadow',
        isSelected ? 'border-(--color-accent) ring-1 ring-(--color-accent)' : 'border-(--color-border)',
      )}
    >
      <header className="flex flex-wrap items-start gap-3 px-4 pt-4 @sm:px-5">
        <StateIcon state={state} className="mt-1.5" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-(--color-fg-subtle)">
            <span className="truncate font-mono">{item.capability}</span>
            <OperationChip operation={requirement.operation} />
            {requirement.renamedFrom && <span>was “{requirement.renamedFrom}”</span>}
          </div>
          <h3 id={titleId} className="mt-0.5 break-words text-base font-semibold leading-6 text-(--color-fg)">{requirement.name}</h3>
        </div>
        {views.length > 1 && !isEditing && (
          <div role="group" aria-label="What to show" className="flex max-w-full flex-shrink-0 flex-wrap rounded-md border border-(--color-border) p-0.5">
            {views.map(option => (
              <Button
                key={option} variant="ghost" size="xs" aria-pressed={option === view} onClick={() => onView(item.key, option)}
                className={cn('h-6 border-0 px-2', option === view && 'bg-(--color-surface-hi) text-(--color-fg)')}
              >
                {cardViewLabel(option, item)}
              </Button>
            ))}
          </div>
        )}
      </header>

      <div className="space-y-3 px-4 pb-4 pt-3 @sm:px-5 @sm:pl-12">
        {state === 'changed' && acceptance && (
          <Notice tone="warning">The text changed since you accepted it {formatRelative(acceptance.at * 1000)}.</Notice>
        )}
        {item.warning && <Notice tone="warning">{item.warning}</Notice>}
        {issues.map((issue, i) => <IssueNotice key={i} issue={issue} />)}
        {content.note && <p className="text-sm text-(--color-fg-muted)">{content.note}</p>}

        {isEditing ? (
          <RequirementEditor project={project} source={source} item={item} actions={actions} onSaved={onSelect} />
        ) : (
          <RequirementText
            view={content.view}
            scenarioAside={({ name }) => (
              <IconButton
                label={`Comment on example ${name}`}
                onClick={() => onComment(item, name)}
                className="ml-auto rounded p-1 text-(--color-fg-subtle) opacity-0 transition-opacity hover:bg-(--color-surface-hi) hover:text-(--color-fg) focus-visible:opacity-100 group-hover/example:opacity-100"
              >
                <Icon name="MessageSquarePlus" size="sm" />
              </IconButton>
            )}
            scenarioFooter={({ name }) => <Comments {...thread} scenario={name} comments={commentsOn(name)} />}
          />
        )}
        <Comments {...thread} scenario={null} comments={[...commentsOn(null), ...strayComments]} />

        {!isEditing && (
          <footer className="flex flex-wrap items-center gap-2 pt-1">
            {state === 'accepted' ? (
              <>
                <Chip tone="success" className="h-7 px-2 text-xs"><Icon name="Check" size="sm" />Accepted</Chip>
                <Button variant="ghost" size="xs" onClick={() => actions.withdraw(item)}>Undo</Button>
              </>
            ) : (
              <Button variant={isSelected ? 'primary' : 'secondary'} size="xs" leadingIcon={<Icon name="Check" size="sm" />} onClick={() => onAccept(item)}>
                {state === 'changed' ? 'Accept new text' : 'Accept'}
              </Button>
            )}
            <Button variant="ghost" size="xs" leadingIcon={<Icon name="MessageSquare" size="sm" />} onClick={() => onComment(item, null)}>Comment</Button>
            {canEdit && <Button variant="ghost" size="xs" leadingIcon={<Icon name="Pencil" size="sm" />} onClick={() => onEdit(item)}>Edit</Button>}
            <OpenInEditor project={project} root="project" path={item.path} line={requirement.range.start + 1} labelled />
          </footer>
        )}
      </div>
    </article>
  )
})
