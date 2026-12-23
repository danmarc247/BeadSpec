import { useAppState } from '../../../contexts/HashStateContext'
import { useModules } from '../../../hooks/useModules'
import { useActiveProject } from '../../../hooks/useProject'
import { projectBaseName, projectOriginTag } from '../../../lib/projectPath'
import { openAddProject } from '../../../stores/addProject'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { useViews } from '../../layout/useViews'
import { viewSelectionState, type TopLevelView } from '../../layout/viewSelection'
import { Button } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import { StepPage } from '../StepPage'
import { useSetup } from '../setupContext'

/** The first page for each role, and what it is good for. */
const FIRST: Record<'manager' | 'developer', { view: TopLevelView; label: string; lead: string }> = {
  manager: { view: 'progress', label: 'Open Progress', lead: 'Progress shows how far each plan is. Look at “stuck” first: that is where somebody needs an answer.' },
  developer: { view: 'ready', label: 'Show ready work', lead: 'Ready lists the work that nothing is blocking. Pick one, read the plan behind it and start.' },
}

export function FinishStep() {
  const { role, goTo, finish } = useSetup()
  const { setState } = useAppState()
  const project = useActiveProject()
  const { views, activeView } = useViews()
  const { openspec } = useModules()
  const { enableGasCity, enableGitCodeViews } = useModuleSettingsStore()

  const manager = role === 'manager'
  const parts = [openspec && (manager ? 'Plans' : 'OpenSpec'), enableGasCity && (manager ? 'Agent teams' : 'Gas City'), !manager && enableGitCodeViews && 'Git and code']
    .filter(part => part !== false)
  const first = views.some(view => view.id === FIRST[role].view) ? FIRST[role] : null

  const show = (view: TopLevelView) => { setState(viewSelectionState(view)); finish() }
  const primary = !project
    ? { label: 'Add a project', onClick: () => { finish(); openAddProject() } }
    : first ? { label: first.label, onClick: () => show(first.view) } : { label: 'Open BeadSpec', onClick: () => show(activeView) }

  return (
    <StepPage
      title="You are ready"
      lead={!project ? 'Add a project when you have one. Until then there is not much to see.' : first?.lead ?? 'Your project is open. Everything you chose here can be changed in Settings.'}
      primary={primary}
      secondary={!project && <Button size="lg" onClick={finish}>Look around first</Button>}
    >
      <dl className="divide-y divide-(--color-border) rounded-xl bg-(--color-surface) px-5 py-1">
        <Summary icon={manager ? 'ChartNoAxesColumn' : 'CodeXml'} name="Your view" onChange={() => goTo('role')}>{manager ? 'Plan and follow progress' : 'Write code'}</Summary>
        <Summary icon="Folder" name="Project" onChange={() => goTo('project')}>
          {project ? [projectBaseName(project), projectOriginTag(project)].filter(Boolean).join(' · ') : 'None yet'}
        </Summary>
        <Summary icon="LayoutGrid" name="Parts" onChange={() => goTo('parts')}>{parts.join(', ') || 'Only the work list'}</Summary>
      </dl>
      <p className="mt-3 px-1 text-xs text-(--color-fg-subtle)">You find this setup again in Settings, in the help and in the command palette.</p>
    </StepPage>
  )
}

function Summary({ icon, name, onChange, children }: { icon: IconName; name: string; onChange: () => void; children: string }) {
  return (
    <div className="flex items-center gap-3.5 py-3.5">
      <Icon name={icon} size="lg" className="shrink-0 text-(--color-fg-muted)" />
      <div className="min-w-0 flex-1">
        <dt className="text-xs text-(--color-fg-subtle)">{name}</dt>
        <dd className="truncate text-sm font-medium">{children}</dd>
      </div>
      <Button variant="ghost" aria-label={`Change: ${name}`} onClick={onChange}>Change</Button>
    </div>
  )
}
