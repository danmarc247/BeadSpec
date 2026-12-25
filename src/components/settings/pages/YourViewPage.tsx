import { useSettings } from '../../../contexts/SettingsContext'
import { useModules } from '../../../hooks/useModules'
import { useHideTab } from '../../layout/hideTab'
import { useViews } from '../../layout/useViews'
import { ALL_VIEWS } from '../../layout/viewSelection'
import { useRufloAvailable } from '../../memory-browser/useRufloAvailable'
import { HEALTH_TABS, ISSUE_TABS, RUFLO_HEALTH_TABS, isLastOf, tabKey, tabName, type TabKey } from '../../../lib/tabs'
import { setChatEnabled, useChatSettings } from '../../../stores/chatSettings'
import { useModuleSettingsStore, type WorkspaceRole } from '../../../stores/moduleSettings'
import { openSetup, useOnboarding } from '../../../stores/onboarding'
import { closeSettings } from '../../../stores/settingsWindow'
import { Button } from '../../ui/Button'
import { Choice, RadioMark } from '../../ui/Choice'
import { TextInput } from '../../ui/Field'
import { SettingRow, SettingsGroup, SwitchRow } from '../parts'

const ROLES: ReadonlyArray<{ role: WorkspaceRole; name: string; text: string }> = [
  { role: 'manager', name: 'For project managers', text: 'Plans, progress and decisions, without code terms.' },
  { role: 'developer', name: 'For developers', text: 'All parts, including Git, code flows and what a change can affect.' },
]

export function YourViewPage() {
  const { settings, updateSettings } = useSettings()
  const { openspec, setOpenSpec, applyRole, isChanged } = useModules()
  const role = useModuleSettingsStore(s => s.role)
  const unfinished = useOnboarding(s => s.skipped)
  const gasCity = useModuleSettingsStore(s => s.enableGasCity)
  const setGasCity = useModuleSettingsStore(s => s.setEnableGasCity)
  const gitViews = useModuleSettingsStore(s => s.enableGitCodeViews)
  const setGitViews = useModuleSettingsStore(s => s.setEnableGitCodeViews)

  const chat = useChatSettings(s => s.enabled)

  const { listed, reachable } = useViews()
  const { available: rufloAvailable } = useRufloAvailable()
  const ruflo = settings.features.ruflo
  const tracker = reachable.find(view => view.id === 'tracker')
  const sessions = reachable.find(view => view.id === 'past-sessions')
  const work = ALL_VIEWS.filter(view => !view.feature)
  /** The last tabs of the navigation cannot go away with their part. */
  const part = (on: boolean, feature: string, description: string) => {
    const isLast = on && isLastOf(listed, ALL_VIEWS.filter(view => view.feature === feature).map(view => view.id))
    return { checked: on, locked: isLast, description: isLast ? 'It has the last tab, so it stays on.' : description }
  }

  return (
    <>
      <section data-setting="Role" className="@container">
        <div role="radiogroup" aria-label="Role" className="grid gap-2 @compact:grid-cols-2">
          {ROLES.map(option => (
            <Choice
              key={option.role}
              name="settings-role"
              value={option.role}
              checked={role === option.role}
              mark={false}
              onChoose={() => applyRole(option.role)}
              className={role === option.role ? 'items-start' : 'items-start bg-(--color-surface) shadow-(--shadow-panel) hover:bg-(--color-surface-hi)'}
            >
              <RadioMark checked={role === option.role} />
              <span>
                <span className="block font-medium">{option.name}</span>
                <span className="mt-0.5 block text-xs text-pretty text-(--color-fg-muted)">{option.text}</span>
              </span>
            </Choice>
          ))}
        </div>
        {isChanged && (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-(--color-fg-muted)">
            You changed some of the parts or tabs below.
            <Button variant="link" className="text-xs" onClick={() => applyRole(role)}>Use the usual ones again</Button>
          </p>
        )}
      </section>

      <SettingsGroup title="Parts of the app" note="A part that is off is hidden everywhere, with its tabs. Nothing is deleted, and nothing stops running.">
        <SwitchRow label="OpenSpec" {...part(openspec, 'openspec', 'Written plans, their specs and tasks')} onChange={setOpenSpec} />
        <TabSwitch nested place="view" tab={tabKey('view', 'changes')} label="OpenSpec" partIsOn={openspec} />
        <SwitchRow label="Gas City" {...part(gasCity, 'gascity', 'Teams of coding agents and what they work on')} onChange={setGasCity} />
        <TabSwitch nested place="view" tab={tabKey('view', 'gascity')} label="Gas City" partIsOn={gasCity} />
        <SwitchRow
          nested label="Chat from Slack and Discord" checked={gasCity && chat} locked={!gasCity} onChange={setChatEnabled}
          description="Adds the tab Chat to Gas City. It explains what it is good for and sets it up."
        />
        <SwitchRow label="Git & PR / Code views" {...part(gitViews, 'git', 'Code flows, code changes, impact, pull request reviews and branch labels')} onChange={setGitViews} />
        <TabSwitch nested place="view" tab={tabKey('view', 'processes')} label="Code flows" partIsOn={gitViews} />
        <TabSwitch nested place="issue" tab={tabKey('issue', 'code')} label="Code changes" partIsOn={gitViews} />
        <TabSwitch nested place="issue" tab={tabKey('issue', 'impact')} label="Impact" partIsOn={gitViews} />
        <SwitchRow
          label="Ruflo integration"
          {...part(ruflo, 'ruflo', 'What coding agents noted down, in Memory, in Health and next to an issue')}
          onChange={on => updateSettings({ features: { ...settings.features, ruflo: on } })}
        />
        <TabSwitch
          nested place="view" tab={tabKey('view', 'memory')} label="Memory" partIsOn={ruflo}
          description={ruflo && !rufloAvailable && role === 'manager' ? 'It is listed once Ruflo is installed. Until then, the command palette opens it.' : undefined}
        />
      </SettingsGroup>

      <SettingsGroup title="Tabs for the work" note="A hidden tab still opens from links and the command palette. A right click on a tab hides it, too.">
        {work.map(view => (
          <TabSwitch
            key={view.id} place="view" tab={tabKey('view', view.id)} label={view.label}
            description={view.id === 'needs-you' ? `${view.description}. While the tab is off, the bell at the top shows how many.` : view.description}
          />
        ))}
        {tracker && <TabSwitch place="view" tab={tabKey('view', 'tracker')} label={tracker.label} description={tracker.description} />}
        {sessions && <TabSwitch place="view" tab={tabKey('view', 'past-sessions')} label={sessions.label} description={sessions.description} />}
      </SettingsGroup>

      <SettingsGroup title="Tabs in an issue" note="Details always stay.">
        {ISSUE_TABS.filter(({ id }) => id === 'dependencies' || id === 'activity')
          .map(({ id, label }) => <TabSwitch key={id} place="issue" tab={tabKey('issue', id)} label={label} />)}
      </SettingsGroup>

      <SettingsGroup title="Tabs in Health">
        {HEALTH_TABS.map(({ id, label }) => <TabSwitch key={id} place="health" tab={tabKey('health', id)} label={label} partIsOn={ruflo || !RUFLO_HEALTH_TABS.includes(id)} />)}
      </SettingsGroup>

      <SettingsGroup title="You">
        <SettingRow label="Your name" htmlFor="settings-actor" description="As it is written in the issues. Focus lists what is assigned to it.">
          <TextInput id="settings-actor" value={settings.actor} onChange={event => updateSettings({ actor: event.target.value })} placeholder="me" className="@compact:w-56" />
        </SettingRow>
        <SettingRow
          label="Setup"
          description={unfinished ? 'You left it early. It goes on where you stopped.' : 'Goes through your view, project, tools and parts, one page each.'}
        >
          <Button className="self-start @compact:self-center" onClick={() => { closeSettings(); openSetup() }}>{unfinished ? 'Finish the setup' : 'Run the setup'}</Button>
        </SettingRow>
      </SettingsGroup>
    </>
  )
}

interface TabSwitchProps {
  place: 'view' | 'issue' | 'health'
  tab: TabKey
  label: string
  description?: string
  nested?: boolean
  partIsOn?: boolean
}

function TabSwitch({ place, tab, label, description, nested, partIsOn = true }: TabSwitchProps) {
  const { hidden, setShown, reasonToKeep } = useHideTab()
  const isShown = partIsOn && !hidden.includes(tab)
  const reason = isShown ? reasonToKeep(tab) : null
  return (
    <SwitchRow
      label={nested ? `${label} tab${place === 'issue' ? ' in issues' : ''}` : label}
      name={tabName(place, label)}
      nested={nested}
      description={reason ?? description}
      locked={!partIsOn || reason !== null}
      checked={isShown}
      onChange={shown => setShown(tab, shown)}
    />
  )
}
