import { Suspense, lazy, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSetAppState } from '../../contexts/HashStateContext'
import type { OpenSpecState } from '../../hooks/useHashState'
import { useChangeReview, useChangeValidation, useReviewActions } from '../../hooks/useSpecReview'
import { useOpenPlanNews } from '../../hooks/useUnseen'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { listChanges } from '../../ipc'
import { VIEW_ONLY_EXPLANATION } from '../../lib/projectGovernance'
import { planNewsSentence } from '../../lib/unseen'
import { openChangePrompt } from '../../stores/changePrompt'
import { isSshProject } from '../../lib/projectPath'
import { useGitViews } from '../../stores/moduleSettings'
import { useWorkspaceStore } from '../../stores/workspace'
import { CodeChanges } from '../code-changes/CodeChanges'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { Tabs } from '../ui/Tabs'
import { ArchiveDialog } from './ArchiveDialog'
import { ChangeOverview } from './ChangeOverview'
import { Chip, Notice } from './parts'
import { StoreLine } from './PlanningStore'
import { RequirementReview } from './RequirementReview'
import { HelpLink } from '../help/HelpLink'
import { NewsNote } from '../unseen/News'

const AgentSessionView = lazy(() => import('./agent-session/AgentSessionView'))

interface ChangePageProps {
  project: string
  change: string
  section: OpenSpecState['section']
  requirement: string | undefined
  onNavigate: (state: OpenSpecState) => void
}

/** Mount with a `key` per project and change, so that no state leaks into the next one. */
export function ChangePage({ project, change, section, requirement, onNavigate }: ChangePageProps) {
  const review = useChangeReview(project, change)
  const validation = useChangeValidation(project, review)
  const actions = useReviewActions(project, change)
  const [archiving, setArchiving] = useState(false)
  const setState = useSetAppState()
  const openDocTab = useWorkspaceStore(state => state.openDocTab)
  const { data: changes } = useQuery({ queryKey: ['openspec-changes', project], queryFn: () => listChanges(project) })
  const slug = changes?.find(c => c.name === change)?.slug ?? change.replace(/^\d{4}-\d\d-\d\d-/, '')

  const news = useOpenPlanNews(project, slug)

  const isViewOnly = useIsViewOnly(project)
  const isArchived = review.source?.is_archived ?? false
  const canWrite = !isArchived && !isViewOnly
  const showsCode = useGitViews()
  const chosen = section === 'code' && !showsCode ? undefined : section
  // Chosen once, so that the page stays when the first requirement is written on it.
  const [first, setFirst] = useState<'requirements' | 'overview' | null>(null)
  if (!first && review.source) setFirst(review.items.length > 0 ? 'requirements' : 'overview')
  const current = chosen ?? first ?? 'overview'
  const open = (next: NonNullable<OpenSpecState['section']>, key?: string) => onNavigate({ change, section: next, requirement: key })

  return (
    <div data-tour="openspec-change-page" className="@container flex h-full flex-col">
      <Tabs.Root value={current} onValueChange={value => open(value as typeof current)} className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-(--color-border) px-4 @sm:px-5">
          <Button variant="ghost" size="xs" className="-ml-2" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={() => onNavigate({})}>Changes</Button>
          <h2 className="min-w-0 truncate font-mono text-sm font-semibold text-(--color-fg)">{change}</h2>
          <HelpLink topic="openspec.change" />
          {isArchived && <Chip>Archived</Chip>}
          {review.source && !isArchived && (
            <Button size="xs" variant="ghost" data-tour="openspec-copy-prompt" leadingIcon={<Icon name="ClipboardCopy" size="sm" />} onClick={() => openChangePrompt(project, change)}>
              Copy prompt
            </Button>
          )}
          <Tabs.List className="ml-auto border-b-0 pt-1.5" aria-label="Parts of the change">
            <Tabs.Trigger value="overview">Overview</Tabs.Trigger>
            <Tabs.Trigger value="requirements">
              Requirements{review.progress.total > 0 && <span className="ml-1.5 tabular-nums text-(--color-fg-subtle)">{review.progress.accepted}/{review.progress.total}</span>}
            </Tabs.Trigger>
            <Tabs.Trigger value="agent">Explore &amp; Build</Tabs.Trigger>
            {showsCode && <Tabs.Trigger value="code">Code changes</Tabs.Trigger>}
          </Tabs.List>
        </div>
        <StoreLine project={project} className="mx-4 mt-3 flex-shrink-0 @sm:mx-5" />
        {news && <NewsNote className="mx-4 mt-3 flex-shrink-0 @sm:mx-5">{planNewsSentence(news)}</NewsNote>}
        {isViewOnly && (
          <Notice tone="info" className="mx-4 mt-3 flex-shrink-0 @sm:mx-5">
            {VIEW_ONLY_EXPLANATION}
          </Notice>
        )}
        {isSshProject(project) && !isViewOnly && (
          <Notice tone="info" className="mx-4 mt-3 flex-shrink-0 @sm:mx-5">
            This project is on another computer. Edits are saved there, and OpenSpec runs there. Your review stays on this computer.
          </Notice>
        )}
        {review.damagedCopy && (
          <Notice tone="warning" role="alert" className="mx-4 mt-3 flex-shrink-0 @sm:mx-5">
            The saved review of this change was damaged, so the review starts again. The old file was kept as <span className="break-all font-mono text-xs">{review.damagedCopy}</span>.
          </Notice>
        )}
        {current === 'code' ? (
          // Needs only git, so it also works when the texts of the change cannot be read.
          <Tabs.Content value="code" className="min-h-0 flex-1">
            <CodeChanges key={change} project={project} subject={{ kind: 'change', name: change, slug }} />
          </Tabs.Content>
        ) : review.error ? (
          <ErrorState title="Could not open this change" description={String(review.error)} retry={review.retry} />
        ) : review.isLoading ? (
          <div role="status" aria-label="Loading the change" className="mx-auto w-full max-w-4xl space-y-4 p-6">
            {[1, 2, 3].map(i => <Skeleton key={i} className="h-36 w-full rounded-lg" />)}
          </div>
        ) : (
          <>
            <Tabs.Content value="overview" className="min-h-0 flex-1">
              <ChangeOverview
                project={project} slug={slug} review={review} validation={validation} canWrite={canWrite}
                onReview={key => open('requirements', key)} onArchive={() => setArchiving(true)}
                onUpdateReview={actions.update}
              />
            </Tabs.Content>
            <Tabs.Content value="requirements" className="min-h-0 flex-1">
              <RequirementReview
                project={project} review={review} validation={validation} actions={actions} canEdit={canWrite}
                initial={requirement} onFinish={() => open('overview')}
              />
            </Tabs.Content>
            <Tabs.Content value="agent" className="min-h-0 flex-1">
              <Suspense
                fallback={
                  <div role="status" aria-label="Loading Explore and Build" className="mx-auto w-full max-w-4xl space-y-4 p-6">
                    <Skeleton className="h-10 w-full rounded-lg" />
                    <Skeleton className="h-48 w-full rounded-lg" />
                  </div>
                }
              >
                <AgentSessionView
                  project={project}
                  change={change}
                  slug={slug}
                  source={review.source}
                  canWrite={canWrite}
                />
              </Suspense>
            </Tabs.Content>
          </>
        )}
      </Tabs.Root>
      {archiving && (
        <ArchiveDialog
          project={project} change={change} progress={review.progress} onClose={() => setArchiving(false)}
          onShow={part => {
            if (part !== 'tasks') return open(part)
            setState({ view: 'all' })
            openDocTab(change, 'tasks.md')
          }}
          onArchived={name => onNavigate({ change: name, section: 'overview' })}
        />
      )}
    </div>
  )
}
