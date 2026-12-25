import { useCallback, useState } from 'react'
import { useAppState } from '../../contexts/HashStateContext'
import type { OpenSpecState } from '../../hooks/useHashState'
import { useActiveProject, useProjectCapabilities } from '../../hooks/useProject'
import { useIsViewOnly } from '../../hooks/useProjectPermission'
import { usePlanningHome } from '../../hooks/usePlanningHome'
import { useSpecEvents } from '../../hooks/useSpecReview'
import { isSample } from '../../lib/learn/sample'
import { VIEW_ONLY_EXPLANATION } from '../../lib/projectGovernance'
import { cn } from '../../lib/cn'
import { openProjectPrompt } from '../../stores/changePrompt'
import { ChangesBrowser } from '../changes-browser/ChangesBrowser'
import { LearnButton } from '../learn/LearnButton'
import { OpenSpecSetup } from '../setup/OpenSpecSetup'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Tabs } from '../ui/Tabs'
import { ChangePage } from './ChangePage'
import { CleanUp } from './CleanUp'
import { NewChangeDialog } from './NewChangeDialog'
import { StoreBanner } from './PlanningStore'
import { SpecsBrowser } from './SpecsBrowser'
import { ValidateAllDialog } from './ValidateAllDialog'
import { WorkspaceTools, type OpenSpecTool } from './WorkspaceTools'
import { WorkflowPickerButton } from '../workflows/WorkflowPickerButton'

/** The OpenSpec view: the list of changes, the main specs, and one open change. */
export function OpenSpecView() {
  const project = useActiveProject()
  return project ? <OpenSpecOf key={project} project={project} /> : <ChangesBrowser />
}

/** A project without its own folder can still use a store. */
function OpenSpecOf({ project }: { project: string }) {
  const isMissing = useProjectCapabilities()?.has_openspec === false
  const home = usePlanningHome(project)
  const [showsStores, setShowsStores] = useState(false)
  if (!isMissing || home.data?.home?.store || home.data?.chosen) return <ProjectOpenSpec project={project} />
  return (
    <>
      <OpenSpecSetup project={project} onStores={isSample() ? undefined : () => setShowsStores(true)} />
      {showsStores && <WorkspaceTools project={project} start="external" onClose={() => setShowsStores(false)} />}
    </>
  )
}

function ProjectOpenSpec({ project }: { project: string }) {
  const { state, setState } = useAppState()
  const isViewOnly = useIsViewOnly(project)
  const { tab = 'changes', change, spec, section, requirement } = state.openspec ?? {}
  const [dialog, setDialog] = useState<'new' | 'validate' | { tool: OpenSpecTool } | null>(null)
  const navigate = useCallback((openspec: OpenSpecState) => {
    setDialog(null)
    setState({ openspec })
  }, [setState])
  const updates = useSpecEvents(project)

  return (
    <div data-tour="openspec-workspace" className="@container h-full">
      {change && <ChangePage key={change} project={project} change={change} section={section} requirement={requirement} onNavigate={navigate} />}
      {/* The lists stay mounted below an open change, so going back keeps the search and position. */}
      <Tabs.Root
        value={tab} onValueChange={value => navigate(value === 'specs' || value === 'cleanup' ? { tab: value } : {})}
        className={cn('flex h-full flex-col', change && 'hidden')}
      >
        <div className="flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-(--color-border) px-4 @sm:px-5">
          <Tabs.List className="mr-auto border-b-0 pt-1.5" aria-label="OpenSpec">
            <Tabs.Trigger value="changes">Changes</Tabs.Trigger>
            <Tabs.Trigger value="specs" data-tour="openspec-specs-tab">Specs</Tabs.Trigger>
            <Tabs.Trigger value="cleanup">Clean up</Tabs.Trigger>
          </Tabs.List>
          {!isSample() && <span role="status" className="text-xs text-(--color-fg-muted)">{updates}</span>}
          <LearnButton id="openspec" />
          {!isSample() && <Button variant="ghost" size="xs" onClick={() => setDialog({ tool: 'doctor' })}>OpenSpec tools</Button>}
          {!isSample() && <Button variant="ghost" size="xs" onClick={() => openProjectPrompt(project)}>Agent prompts</Button>}
          <WorkflowPickerButton project={project} initialScope="change" variant="ghost" size="xs" />
          <Button variant="ghost" size="xs" data-tour="openspec-validate-all" leadingIcon={<Icon name="ListChecks" size="sm" />} onClick={() => setDialog('validate')}>Check all</Button>
          <Button
            size="xs"
            data-tour="openspec-new-change"
            disabled={isViewOnly}
            title={isViewOnly ? VIEW_ONLY_EXPLANATION : undefined}
            leadingIcon={<Icon name="Plus" size="sm" />}
            onClick={() => setDialog('new')}
          >
            New change
          </Button>
        </div>
        <StoreBanner project={project} onManage={() => setDialog({ tool: 'external' })} />
        <Tabs.Content forceMount value="changes" className={cn('min-h-0 flex-1', tab !== 'changes' && 'hidden')}><ChangesBrowser /></Tabs.Content>
        <Tabs.Content value="specs" className="min-h-0 flex-1"><SpecsBrowser project={project} selected={spec} onNavigate={navigate} /></Tabs.Content>
        <Tabs.Content value="cleanup" className="min-h-0 flex-1"><CleanUp project={project} onNavigate={navigate} /></Tabs.Content>
      </Tabs.Root>
      {dialog !== null && typeof dialog === 'object' && <WorkspaceTools project={project} start={dialog.tool} onClose={() => setDialog(null)} />}
      {dialog === 'new' && <NewChangeDialog project={project} onClose={() => setDialog(null)} onCreated={name => navigate({ change: name, section: 'overview' })} />}
      {dialog === 'validate' && <ValidateAllDialog project={project} onClose={() => setDialog(null)} onOpen={navigate} onOpenTool={tool => setDialog({ tool })} />}
    </div>
  )
}
