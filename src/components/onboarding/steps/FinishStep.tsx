import { useSetAppState } from '../../../contexts/HashStateContext'
import { useSettings } from '../../../contexts/SettingsContext'
import { useModules } from '../../../hooks/useModules'
import { useActiveProject } from '../../../hooks/useProject'
import { projectBaseName, projectOriginTag } from '../../../lib/projectPath'
import { openAddProject } from '../../../stores/addProject'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { useViews } from '../../layout/useViews'
import { viewSelectionState, type TopLevelView } from '../../../lib/viewSelection'
import { Button } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import { StepPage } from '../StepPage'
import { useSetup } from '../setupContext'

/** The first page for each role, and what it is good for. */
const FIRST: Record<'manager' | 'developer', { view: TopLevelView; label: string; lead: string }> = {
  manager: { view: 'progress', label: 'Open Progress', lead: 'Progress shows how far each plan is. “Needs you” lists what waits for your answer.' },
  developer: { view: 'ready', label: 'Show ready work', lead: 'Ready lists the work that nothing is blocking. Pick one, read the plan behind it and start.' },
}

export function FinishStep() {
  const { role, goTo, finish } = useSetup()
  const { settings } = useSettings()
  const setState = useSetAppState()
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
    : first ? { label: first.label, onClick: () => show(first.view) } : { label: 'Open BeadSpec+', onClick: () => show(activeView) }

  return (
    <StepPage
      title="Setup finished"
      lead={!project ? 'Add a project when you have one. Until then, the views are empty.' : first?.lead ?? 'Your project is open. Everything you chose here can be changed in Settings.'}
      context="Review your choices below, or use Change on any row to adjust a step before opening BeadSpec+."
      primary={primary}
      secondary={!project && <Button size="lg" onClick={finish}>Look around first</Button>}
    >
      <dl className="divide-y divide-(--color-border) rounded-xl bg-(--color-surface) px-5 py-1">
        <Summary icon={manager ? 'ChartNoAxesColumn' : 'CodeXml'} name="Your view" onChange={() => goTo('role')}>{manager ? 'Plan and follow progress' : 'Write code'}</Summary>
        <Summary icon="Folder" name="Project" onChange={() => goTo('project')}>
          {project ? [projectBaseName(project), projectOriginTag(project)].filter(Boolean).join(' · ') : 'None yet'}
        </Summary>
        <Summary icon="LayoutGrid" name="Parts" onChange={() => goTo('parts')}>{parts.join(', ') || 'Only the work list'}</Summary>
        {!manager && (
          <Summary icon="SlidersHorizontal" name="Advanced mode" onChange={() => goTo('parts')}>
            {settings.advancedMode ? 'On — diagnostics and low-level settings shown' : 'Off — focused on everyday views'}
          </Summary>
        )}
      </dl>
      <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-(--color-border) bg-(--color-surface) px-4 py-3 text-xs">
        <div>
          <kbd className="rounded border border-(--color-border-strong) bg-(--color-bg) px-1.5 py-0.5 font-mono text-2xs text-(--color-fg)">Ctrl+K</kbd>
          <p className="mt-1 text-(--color-fg-subtle)">Jump to any view, issue or setting</p>
        </div>
        <div>
          <kbd className="rounded border border-(--color-border-strong) bg-(--color-bg) px-1.5 py-0.5 font-mono text-2xs text-(--color-fg)">N</kbd>
          <p className="mt-1 text-(--color-fg-subtle)">Create a new Beads issue</p>
        </div>
        <div>
          <kbd className="rounded border border-(--color-border-strong) bg-(--color-bg) px-1.5 py-0.5 font-mono text-2xs text-(--color-fg)">?</kbd>
          <p className="mt-1 text-(--color-fg-subtle)">Open shortcuts &amp; in-app help</p>
        </div>
      </div>
      <p className="mt-3 px-1 text-xs text-(--color-fg-subtle)">You can open this setup again in Settings, in the help and in the command palette.</p>
    </StepPage>
  )
}

function Summary({ icon, name, onChange, children }: { icon: IconName; name: string; onChange: () => void; children: string }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3.5 py-3.5">
      <dt className="contents">
        <Icon name={icon} size="lg" className="row-span-2 text-(--color-fg-muted)" />
        <span className="text-xs text-(--color-fg-subtle)">{name}</span>
      </dt>
      <dd className="col-start-2 truncate text-sm font-medium">{children}</dd>
      <dd className="col-start-3 row-span-2 row-start-1">
        <Button variant="ghost" aria-label={`Change: ${name}`} onClick={onChange}>Change</Button>
      </dd>
    </div>
  )
}
