import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useSettings } from '../../contexts/SettingsContext'
import { useChangePlan, useTaskFiles, type ChangeReview, type ChangeValidation } from '../../hooks/useSpecReview'
import { useHasBeads } from '../../hooks/useProject'
import { useTasksValue } from '../../hooks/useTasks'
import { useWorkCosts } from '../../hooks/useWorkCosts'
import { getChangeBeadsProgress } from '../../ipc'
import { compact } from '../gas-city/overview/usageText'
import { formatCostShort, totalTokens } from '../../lib/workCosts'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { isSample } from '../../lib/learn/sample'
import { ArtifactInstructions } from './ArtifactInstructions'
import { changeStages, nextStep, type NextAction, type Stage, type StageState } from '../../lib/openspec/stages'
import type { ExplainedIssue } from '../../lib/openspec/validation'
import { openCityDispatch } from '../../stores/cityDispatch'
import { useProjectIntegrations } from '../../hooks/useProjectIntegrations'
import { useWorkspaceStore } from '../../stores/workspace'
import { OpenInEditor } from '../editor/OpenInEditor'
import { RelatedSessions } from '../past-sessions/RelatedSessions'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { ImportDialog } from './ImportDialog'
import { ChangeActions } from './LifecycleActions'
import { PlanDifferences } from './PlanDifferences'
import { ReviewLoopPanel } from './ReviewLoopPanel'
import { SpecCoveragePanel } from './SpecCoveragePanel'
import { WorktreePanel } from './WorktreePanel'
import { ChangeDocuments } from './planning/ChangeDocuments'
import { IssueNotice, Notice, ProgressBar, Section } from './parts'
import { hasRetrospectiveArtifact } from '../../lib/openspec/communitySchemas'
import type { ReviewUpdate } from '../../bindings'

interface ChangeOverviewProps {
  project: string
  slug: string
  review: ChangeReview
  validation: ChangeValidation
  canWrite: boolean
  onReview: (requirement?: string) => void
  onArchive: () => void
  onUpdateReview?: (update: ReviewUpdate) => Promise<unknown>
}

export function ChangeOverview({ project, slug, review, validation, canWrite, onReview, onArchive, onUpdateReview }: ChangeOverviewProps) {
  const { source, change, progress, questions } = review
  const { settings } = useSettings()
  const setState = useSetAppState()
  const openDocTab = useWorkspaceStore(state => state.openDocTab)
  const openEpicTab = useWorkspaceStore(state => state.openEpicTab)
  const hasBeads = useHasBeads()
  const allTasks = useTasksValue(tasks => tasks)
  const workCosts = useWorkCosts(project, allTasks)
  const changeCost = workCosts.byChange.get(slug)
  const { gascity: hasGasCity } = useProjectIntegrations(project)
  const [importing, setImporting] = useState(false)
  const name = source!.change
  const isArchived = source!.is_archived
  const plan = useChangePlan(project, name)
  const taskFiles = useTaskFiles(project, name)
  const { data: issues, error: issuesError } = useQuery({
    queryKey: ['openspec-beads-progress', project, slug],
    queryFn: () => getChangeBeadsProgress(project, slug),
    enabled: hasBeads,
  })

  const openQuestions = questions.filter(question => question.answer === null)
  const answered = questions.filter(question => question.answer !== null)
  const position = plan.data && { plan: plan.data, review: progress, openQuestions: openQuestions.length, isArchived }
  const next = position && nextStep(position)
  const folder = isArchived ? `openspec/changes/archive/${name}/` : `openspec/changes/${name}/`
  const openDocument = (path: string) => {
    setState({ view: 'all' })
    openDocTab(name, path.startsWith(folder) ? path.slice(folder.length) : path)
  }
  const showIssues = () => {
    if (issues?.epic_id) {
      setState({ view: 'all' })
      openEpicTab(name, issues.epic_id)
    } else setImporting(true)
  }
  const actions: Record<Exclude<NextAction, null>, ReactNode> = {
    review: <Button variant="primary" size="sm" onClick={() => onReview()}>Review requirements</Button>,
    archive: canWrite && <Button variant="primary" size="sm" onClick={onArchive}>Preview archive</Button>,
    issues: issues && <Button variant="primary" size="sm" onClick={showIssues}>{issues.epic_id ? 'Open linked issues' : 'Import tasks to Beads'}</Button>,
  }

  return (
    <div data-tour="openspec-change-overview" className="@container h-full overflow-y-auto">
      <div className="mx-auto grid max-w-5xl gap-x-10 gap-y-8 px-4 py-5 @sm:px-6 @sm:py-6 @4xl:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0 space-y-8">
          {plan.isPending && <Skeleton className="h-24 w-full rounded-lg" />}
          {plan.error && (
            <Notice tone="warning" role="alert" action={<Button size="xs" onClick={() => void plan.refetch()}>Try again</Button>}>
              Could not find out where this change stands. {String(plan.error)}
            </Notice>
          )}
          {next && (
            <div data-tour="openspec-next-step" className="rounded-lg border border-(--color-border-strong) bg-(--color-surface) px-5 py-4">
              <p className="text-xs font-medium text-(--color-fg-subtle)">Next step</p>
              <h3 className="mt-0.5 text-lg font-semibold text-(--color-fg)">{next.title}</h3>
              <p className="mt-1 max-w-[65ch] text-sm leading-6 text-(--color-fg-muted)">{next.text}</p>
              {next.action && actions[next.action] && <div className="mt-3">{actions[next.action]}</div>}
            </div>
          )}

          {!isArchived && plan.data && !isSample() && (
            <ArtifactInstructions key={name} project={project} change={name} artifacts={plan.data.artifacts.map(row => row.id)} />
          )}
          <ChangeDocuments project={project} source={source!} plan={plan.data} canEdit={canWrite} onOpen={openDocument} />
          {questions.length > 0 && (
            <Section title={openQuestions.length > 0 ? `Open questions (${openQuestions.length})` : 'Questions'}>
              <ul className="divide-y divide-(--color-border) rounded-lg border border-(--color-border)">
                {openQuestions.map(({ path, line, question }) => (
                  <li key={`${path}:${line}`} className="flex items-start gap-3 px-3 py-2.5 text-sm leading-6 text-(--color-fg)">
                    <Icon name="CircleHelp" className="mt-1 flex-shrink-0 text-(--color-warning)" />
                    <span className="min-w-0 flex-1 break-words">{question}</span>
                    <Button variant="link" size="xs" className="px-0 h-6" onClick={() => openDocument(path)}>{path.slice(folder.length)}</Button>
                    <OpenInEditor project={project} root="project" path={path} line={line + 1} />
                  </li>
                ))}
                {answered.length > 0 && (
                  <li className="px-3 py-2 text-sm">
                    <details>
                      <summary className="cursor-pointer text-(--color-fg-muted)">{answered.length} answered</summary>
                      <dl className="mt-2 space-y-2">
                        {answered.map(({ path, line, question, answer }) => (
                          <div key={`${path}:${line}`}>
                            <dt className="text-(--color-fg)">{question}</dt>
                            <dd className="text-(--color-fg-muted)">{answer}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  </li>
                )}
              </ul>
            </Section>
          )}

          {hasBeads && !isArchived && !!taskFiles?.length && <PlanDifferences project={project} change={name} />}

          {!isArchived && (
            <Section
              title="Checks"
              aside={<Button variant="ghost" size="xs" loading={validation.isChecking} onClick={() => void validation.retry()}>Check again</Button>}
            >
              <Checks validation={validation} onShow={issue => {
                const target = change?.requirements.find(r => r.capability === issue.capability && r.requirement.name === issue.requirement)
                return target && (() => onReview(target.key))
              }} />
            </Section>
          )}
          {!isArchived && hasRetrospectiveArtifact(source?.documents ?? []) && (
            <Notice tone="success">
              Evidence-first <code className="font-mono">retrospective.md</code> is present for this change.
            </Notice>
          )}

          {!isArchived && review.storedReview && onUpdateReview && (
            <ReviewLoopPanel
              change={name}
              review={review.storedReview}
              documents={source?.documents ?? []}
              canWrite={canWrite}
              onUpdate={onUpdateReview}
            />
          )}

          {!isArchived && !isSample() && settings.advancedMode && <SpecCoveragePanel project={project} changeSlug={slug} />}

          {!isArchived && !isSample() && <ChangeActions project={project} change={name} />}

          <RelatedSessions project={project} name={slug} what="plan" framed />
        </div>

        <aside className="space-y-8">
          {position && (
            <Section title="Path" tour="openspec-path">
              <ol>
                {changeStages(position).map((stage, i, all) => (
                  <StageRow
                    key={stage.id} stage={stage} isLast={i === all.length - 1}
                    onOpen={stageAction(stage, plan.data?.artifacts.find(a => a.id === stage.id)?.files ?? [], openDocument, onReview)}
                  />
                ))}
              </ol>
              {!isArchived && canWrite && next?.action !== 'archive' && (
                <Button variant="ghost" size="xs" className="mt-1 -ml-2" onClick={onArchive}>Archive early</Button>
              )}
            </Section>
          )}
          {hasBeads && <Section title="Linked issues" tour="openspec-linked-issues">
            {issuesError ? <p className="text-sm text-(--color-fg-muted)">Could not load issues.</p>
              : !issues ? <Skeleton className="h-8 w-full" />
              : issues.epic_id || issues.total > 0 ? (
                <div className="space-y-2 text-sm">
                  <ProgressBar value={issues.done} max={issues.total} label="Closed issues" />
                  <p className="text-(--color-fg-muted)">{issues.done} of {issues.total} issues closed</p>
                  <div className="flex flex-wrap gap-2">
                    {issues.epic_id && <Button size="xs" onClick={showIssues}>Open {issues.epic_id}</Button>}
                    {hasGasCity && !isArchived && issues.done < issues.total && (
                      <Button size="xs" onClick={() => openCityDispatch({ project, change: slug, issues: [], title: slug })}>Send to Gas City…</Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2 text-sm text-(--color-fg-muted)">
                  <p>The tasks of this change are not in Beads yet.</p>
                  {!isArchived && plan.data && plan.data.tasks_total > 0 && next?.action !== 'issues' && (
                    <Button size="xs" onClick={() => setImporting(true)}>Import to Beads</Button>
                  )}
                </div>
              )}
          </Section>}
          {changeCost && (
            <Section title="Cost and tokens">
              <div data-testid="change-cost-summary" className="rounded-lg border border-(--color-border) bg-(--color-surface) px-3.5 py-2.5 text-sm">
                <p className="font-semibold text-(--color-fg) tabular-nums">
                  {formatCostShort(changeCost.costUsd)}
                  {totalTokens(changeCost) > 0 && (
                    <span className="ml-1.5 font-mono text-xs font-normal text-(--color-fg-muted)">
                      {compact(totalTokens(changeCost))} tok
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-(--color-fg-muted) tabular-nums">
                  {[
                    changeCost.inputTokens > 0 || changeCost.outputTokens > 0
                      ? `${compact(changeCost.inputTokens)} in / ${compact(changeCost.outputTokens)} out`
                      : null,
                    changeCost.cacheTokens > 0 ? `${compact(changeCost.cacheTokens)} cache` : null,
                    changeCost.modelCalls > 0 ? `${compact(changeCost.modelCalls)} ${changeCost.modelCalls === 1 ? 'call' : 'calls'}` : null,
                  ].filter(Boolean).join(' · ')}
                </p>
              </div>
            </Section>
          )}
          {!isArchived && !isSample() && (
            <WorktreePanel project={project} change={name} canWrite={canWrite} />
          )}
        </aside>
      </div>
      {importing && <ImportDialog project={project} change={name} onClose={() => setImporting(false)} />}
    </div>
  )
}

function stageAction({ id }: Stage, files: string[], openDocument: (path: string) => void, onReview: () => void) {
  if (id === 'review') return onReview
  return files.length === 1 ? () => openDocument(files[0]) : undefined
}

function Checks({ validation, onShow }: {
  validation: ChangeValidation; onShow: (issue: ExplainedIssue) => (() => void) | undefined
}) {
  const { issues, error, isChecked, isChecking } = validation
  if (error) return <Notice tone="warning" role="alert">Could not run the checks. {errorMessage(error, 'Unknown error')}</Notice>
  if (!isChecked && isChecking && issues.length === 0) return <Skeleton className="h-10 w-full" />
  if (issues.length === 0) return <Notice tone="success" role="status">OpenSpec found no problems.</Notice>
  return (
    <ul className="space-y-2">
      {issues.map((issue, i) => {
        const show = onShow(issue)
        return (
          <li key={i}>
            {(issue.capability || issue.requirement) && (
              <p className="mb-1 text-xs text-(--color-fg-subtle)">{[issue.capability, issue.requirement].filter(Boolean).join(' / ')}</p>
            )}
            <IssueNotice issue={issue} action={show && <Button variant="ghost" size="xs" className="h-6" onClick={show}>Show</Button>} />
          </li>
        )
      })}
    </ul>
  )
}

const STAGE_ICONS: Record<StageState, { icon: IconName; className: string; label: string }> = {
  done: { icon: 'CircleCheck', className: 'text-(--color-success)', label: 'Done' },
  current: { icon: 'CircleDot', className: 'text-(--color-accent)', label: 'Now' },
  waiting: { icon: 'Circle', className: 'text-(--color-fg-subtle)', label: 'Later' },
  skipped: { icon: 'CircleMinus', className: 'text-(--color-fg-subtle)', label: 'Not needed' },
}

function StageRow({ stage: { state, label, detail }, isLast, onOpen }: { stage: Stage; isLast: boolean; onOpen?: () => void }) {
  const { icon, className, label: stateLabel } = STAGE_ICONS[state]
  return (
    <li className="relative flex gap-3 pb-3 last:pb-0">
      {!isLast && <span aria-hidden className="absolute bottom-0 left-[7.5px] top-5 w-px bg-(--color-border-strong)" />}
      <Icon name={icon} role="img" aria-label={stateLabel} className={cn('mt-0.5 flex-shrink-0', className)} />
      <div className="min-w-0 text-sm leading-5">
        {onOpen
          ? <Button variant="link" size="xs" className="px-0 h-5 text-sm text-(--color-fg)" onClick={onOpen}>{label}</Button>
          : <span className={cn('font-medium', state === 'waiting' ? 'text-(--color-fg-muted)' : 'text-(--color-fg)')}>{label}</span>}
        <p className="text-xs text-(--color-fg-subtle)">{detail}</p>
      </div>
    </li>
  )
}
