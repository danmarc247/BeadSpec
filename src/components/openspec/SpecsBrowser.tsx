import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSettings } from '../../contexts/SettingsContext'
import type { OpenSpecState } from '../../hooks/useHashState'
import { useViewFilters } from '../../hooks/useViewFilters'
import { commands, unwrap } from '../../ipc'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { specsFilters } from '../../lib/openspec/filters'
import { plainView } from '../../lib/openspec/review'
import { matchingRequirements, summariseSpecs, type SpecSummary } from '../../lib/openspec/specSearch'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { OpenInEditor } from '../editor/OpenInEditor'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { Skeleton } from '../ui/Skeleton'
import { Chip, Notice } from './parts'
import { SpecCoveragePanel } from './SpecCoveragePanel'
import { RequirementText } from './SpecText'
import { VirtualList, type VirtualListHandle } from './VirtualList'
import { HelpLink } from '../help/HelpLink'

const requirementCount = (n: number) => `${n} ${n === 1 ? 'requirement' : 'requirements'}`

export function SpecsBrowser({ project, selected, onNavigate }: {
  project: string; selected: string | undefined; onNavigate: (state: OpenSpecState) => void
}) {
  const { settings } = useSettings()
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ['spec-list', project],
    queryFn: () => unwrap(commands.readMainSpecs(project)),
  })
  const specs = useMemo(() => summariseSpecs(data ?? []), [data])
  const view = useViewFilters('openspec-specs', specsFilters, specs)
  const deferredQuery = useDeferredValue(view.state.search)
  const found = view.rows
  const current = found.find(spec => spec.id === selected) ?? found[0]
  const list = useRef<VirtualListHandle>(null)
  const index = current ? found.indexOf(current) : -1
  useEffect(() => { if (index >= 0) list.current?.scrollTo(index) }, [index])

  if (error) return <ErrorState title="Could not read the specs" description={errorMessage(error, 'Unknown error')} retry={() => void refetch()} />
  if (isPending) {
    return <div role="status" aria-label="Loading specs" className="space-y-3 p-5">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-12 w-full" />)}</div>
  }
  if (specs.length === 0) {
    return (
      <EmptyState
        icon={<Icon name="BookOpen" size="lg" />} title="No specs yet"
        description="Main specs describe how the system works today. They appear here when you archive the first change."
      />
    )
  }

  return (
    <div data-tour="openspec-specs-browser" className="@container flex h-full min-h-0 flex-col">
      <ViewFilterBar view={view} />
      {settings.advancedMode && (
        <div className="px-4 pt-2 @sm:px-5">
          <SpecCoveragePanel project={project} />
        </div>
      )}
      {found.length === 0 ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <NoMatches view={view} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col @2xl:flex-row">
          <div className="flex max-h-48 flex-shrink-0 flex-col border-b border-(--color-border) @2xl:max-h-none @2xl:w-72 @2xl:border-b-0 @2xl:border-r @5xl:w-80">
            <VirtualList
              ref={list} label="Specs" className="min-h-0 flex-1" itemClassName="px-2" count={found.length} estimate={() => 48} itemKey={i => found[i].id}
              render={i => {
                const { id, spec, changes } = found[i]
                const isCurrent = found[i] === current
                return (
                  <Button
                    variant="ghost" aria-current={isCurrent || undefined} onClick={() => onNavigate({ tab: 'specs', spec: id })}
                    className={cn('h-12 w-full flex-col items-stretch gap-0 border-0 px-3 text-left', isCurrent && 'bg-(--color-surface-hi)')}
                  >
                    <span className="truncate font-mono text-xs text-(--color-fg)">{id}</span>
                    <span className="flex items-center gap-2 text-xs font-normal text-(--color-fg-subtle)">
                      {spec ? requirementCount(spec.requirements.length) : 'Not archived yet'}
                      {changes.length > 0 && <span className="text-(--color-info-fg)">{changes.length} active {changes.length === 1 ? 'change' : 'changes'}</span>}
                    </span>
                  </Button>
                )
              }}
            />
          </div>
          {current && <SpecDetail key={current.id} project={project} summary={current} query={deferredQuery} onNavigate={onNavigate} />}
        </div>
      )}
    </div>
  )
}

function SpecDetail({ project, summary, query, onNavigate }: { project: string; summary: SpecSummary; query: string; onNavigate: (state: OpenSpecState) => void }) {
  const [showAll, setShowAll] = useState(false)
  const { id, spec, changes, file } = summary
  const { requirements, isFiltered } = useMemo(() => matchingRequirements(summary, showAll ? '' : query), [summary, query, showAll])
  const hidden = spec?.requirements.filter(requirement => !requirement.recognised).length ?? 0
  const header = (
    <div className="space-y-3 pb-2">
      <div className="flex min-w-0 items-center gap-1">
        <h2 className="min-w-0 break-words font-mono text-lg font-semibold text-(--color-fg)">{id}</h2>
        <HelpLink topic="openspec.spec" />
      </div>
      {spec?.purpose && <p className="whitespace-pre-line text-sm leading-6 text-(--color-fg-muted)">{spec.purpose}</p>}
      {changes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-(--color-fg-muted)">
          Changed by
          {changes.map(change => (
            <Button key={change} size="xs" className="font-mono" onClick={() => onNavigate({ change, section: 'requirements' })}>{change}</Button>
          ))}
        </div>
      )}
      {!spec && <Notice tone="neutral">This spec does not exist yet. It is created when one of the changes above is archived.</Notice>}
      {hidden > 0 && (
        <Notice tone="warning">
          {requirementCount(hidden)} in this file {hidden === 1 ? 'is' : 'are'} not under “## Requirements”. OpenSpec ignores {hidden === 1 ? 'it' : 'them'} and cannot archive changes to this spec.
        </Notice>
      )}
      {spec && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-(--color-fg-subtle)">
          {isFiltered ? `${requirements.length} of ${requirementCount(spec.requirements.length)} match your search` : requirementCount(requirements.length)}
          {isFiltered && <Button variant="link" size="xs" className="px-0 h-5" onClick={() => setShowAll(true)}>Show all</Button>}
          <span className="ml-auto truncate font-mono text-xs">{file?.path}</span>
          {file && <OpenInEditor project={project} root="project" path={file.path} />}
        </p>
      )}
    </div>
  )
  return (
    <VirtualList
      label={`Requirements of ${id}`} className="min-h-0 min-w-0 flex-1" itemClassName="px-4 @sm:px-6" gap={12}
      count={requirements.length + 1} estimate={index => (index === 0 ? 160 : 180)} itemKey={index => (index === 0 ? 'header' : `${index} ${requirements[index - 1].name}`)}
      render={index => {
        if (index === 0) return <div className="mx-auto max-w-3xl">{header}</div>
        const requirement = requirements[index - 1]
        return (
          <article className="mx-auto max-w-3xl rounded-lg border border-(--color-border) bg-(--color-surface) px-4 py-4 @sm:px-5">
            <div className="mb-2 flex items-start gap-2">
              <h3 className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-base font-semibold text-(--color-fg)">
                {requirement.name}
                {!requirement.recognised && <Chip tone="warning">Ignored by OpenSpec</Chip>}
              </h3>
              {file && <OpenInEditor project={project} root="project" path={file.path} line={requirement.range.start + 1} />}
            </div>
            <RequirementText view={plainView(requirement)} />
          </article>
        )
      }}
    />
  )
}
