import type { ReactNode } from 'react'
import { useSettings } from '../../../contexts/SettingsContext'
import { useModules } from '../../../hooks/useModules'
import { useHasBeads } from '../../../hooks/useProject'
import { useTracker } from '../../../hooks/useTracker'
import type { TopicId } from '../../../lib/help'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { HelpLink } from '../../help/HelpLink'
import { openSettingsPage } from '../../settings/SettingsDialog'
import { useTrackerSetup } from '../../trackers/setupStore'
import { Button } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import { Switch } from '../../ui/Switch'
import { StepPage } from '../StepPage'
import { useSetup } from '../setupContext'

export function PartsStep() {
  const { role } = useSetup()
  const { settings, updateSettings } = useSettings()
  const { openspec, setOpenSpec } = useModules()
  const { enableGasCity, setEnableGasCity, enableGitCodeViews, setEnableGitCodeViews } = useModuleSettingsStore()
  const ruflo = settings.features.ruflo
  const setRuflo = (on: boolean) => updateSettings({ features: { ...settings.features, ruflo: on } })
  const { project, facts, connection } = useTracker()
  const hasBeads = useHasBeads()
  const setTrackerSetup = useTrackerSetup(state => state.setOpen)
  const manager = role === 'manager'

  return (
    <StepPage
      title={manager ? 'What do you want to see?' : 'What do you want to use?'}
      lead="Each part has its own page. Switching one off only hides it: no data is lost, and you can switch it on again in Settings."
      context={manager
        ? 'Turn off sections your team does not use yet to keep the navigation focused.'
        : 'Choose which optional views appear in the sidebar and connect external trackers or coding agents if needed.'}
    >
      <div className="flex flex-col gap-6">
        <ul className="divide-y divide-(--color-border) rounded-xl bg-(--color-surface) px-5 py-1">
          <Part icon="FileText" topic="openspec.what" name={manager ? 'Plans' : 'OpenSpec'} checked={openspec} onChange={setOpenSpec}
            text={manager ? 'What was agreed on, and how far each plan is.' : 'Written plans and requirements, next to the work.'} />
          <Part icon="Building2" topic="gas-city.what" name={manager ? 'Agent teams' : 'Gas City'} checked={enableGasCity} onChange={setEnableGasCity}
            text={manager ? 'What AI workers are doing, and which of them need an answer.' : 'Teams of coding agents: who works on what, and who is stuck.'} />
          {!manager && (
            <>
              <Part icon="GitBranch" name="Git and code" checked={enableGitCodeViews} onChange={setEnableGitCodeViews}
                text="Commits, pull requests and the code behind each issue." />
              <Part icon="NotebookText" topic="beadspec.memory" name="Memory (Ruflo)" checked={ruflo} onChange={setRuflo}
                text="Optional agent notes via ruvnet/ruflo (formerly Claude Flow). Independent of Gas City." />
              <Part icon="SlidersHorizontal" name="Advanced mode" checked={settings.advancedMode}
                onChange={advancedMode => updateSettings({ advancedMode })}
                text="Show diagnostics, activity log, code flows, past sessions, and low-level settings. Hidden views still open from the command palette." />
            </>
          )}
        </ul>
        <section>
          <h2 className="mb-3 text-sm font-medium">{manager ? 'Does your team track work anywhere else?' : 'Connections'}</h2>
          <ul className="divide-y divide-(--color-border) rounded-xl bg-(--color-surface) px-5 py-1">
            <Row icon="Link" name={facts ? facts.name : 'Linear, Jira, GitHub or GitLab'} topic="beadspec.tracker"
              text={!project || !hasBeads
                ? 'Connect it later in Settings, for each project that has a work list.'
                : `See those issues next to ${manager ? 'your work items' : 'your beads'}. Read only.`}>
              {project && hasBeads && <Button onClick={() => setTrackerSetup(true)} aria-label={`${connection ? 'Change' : 'Connect'} the issue tracker`}>{connection ? 'Change' : 'Connect'}</Button>}
            </Row>
            {!manager && (
              <>
                <Row icon="Bot" name="Coding agents" topic="beadspec.coding-agents" text="Let Claude Code, Codex and others use your issues.">
                  <Button aria-label="Set up coding agents" onClick={() => openSettingsPage('agents')}>Set up</Button>
                </Row>
                <Row icon="AppWindow" name="Agent environments" topic="beadspec.agent-environments" text="Optional. What works with Herdr, OpenChamber and others.">
                  <Button aria-label="Look at the agent environments" onClick={() => openSettingsPage('environments')}>Look</Button>
                </Row>
              </>
            )}
          </ul>
        </section>
      </div>
    </StepPage>
  )
}

interface RowProps { icon: IconName; name: string; text: string; topic?: TopicId }

function Part({ checked, onChange, ...row }: RowProps & { checked: boolean; onChange: (on: boolean) => void }) {
  return <Row {...row}><Switch label={row.name} checked={checked} onChange={onChange} /></Row>
}

function Row({ icon, name, text, topic, children }: RowProps & { children: ReactNode }) {
  return (
    <li className="flex items-center gap-3.5 py-3.5">
      <Icon name={icon} size="lg" className="shrink-0 text-(--color-fg-muted)" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{name}</p>
        <p className="text-sm text-(--color-fg-muted)">{text}{topic && <>{' '}<HelpLink topic={topic} text="More" label={`More about ${name}`} /></>}</p>
      </div>
      {children}
    </li>
  )
}
