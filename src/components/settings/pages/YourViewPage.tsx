import { useSettings } from '../../../contexts/SettingsContext'
import { useModules } from '../../../hooks/useModules'
import { useModuleSettingsStore, type WorkspaceRole } from '../../../stores/moduleSettings'
import { openSetup, useOnboarding } from '../../../stores/onboarding'
import { closeSettings } from '../../../stores/settingsWindow'
import { Button } from '../../ui/Button'
import { Choice, RadioMark } from '../../ui/Choice'
import { TextInput } from '../../ui/Field'
import { SettingRow, SettingsGroup, SwitchRow } from '../parts'

const ROLES: ReadonlyArray<{ role: WorkspaceRole; name: string; text: string }> = [
  { role: 'manager', name: 'For project managers', text: 'Plans, progress and decisions, in plain words and without code.' },
  { role: 'developer', name: 'For developers', text: 'Everything, also Git, code flows and what a change can affect.' },
]

export function YourViewPage() {
  const { settings, updateSettings } = useSettings()
  const { openspec, setOpenSpec, applyRole } = useModules()
  const role = useModuleSettingsStore(s => s.role)
  const unfinished = useOnboarding(s => s.skipped)
  // Both roles begin with OpenSpec on, but an older version may have saved it as off.
  const changed = useModuleSettingsStore(s => s.preset) === 'custom' || !openspec
  const gasCity = useModuleSettingsStore(s => s.enableGasCity)
  const setGasCity = useModuleSettingsStore(s => s.setEnableGasCity)
  const gitViews = useModuleSettingsStore(s => s.enableGitCodeViews)
  const setGitViews = useModuleSettingsStore(s => s.setEnableGitCodeViews)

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
        {changed && (
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-(--color-fg-muted)">
            You changed some of the parts below.
            <Button variant="link" className="text-xs" onClick={() => applyRole(role)}>Use the usual parts again</Button>
          </p>
        )}
      </section>

      <SettingsGroup title="Parts of the app" note="Switching a part off only hides it. Nothing is deleted.">
        <SwitchRow label="OpenSpec" description="Written plans, their specs and tasks" checked={openspec} onChange={setOpenSpec} />
        <SwitchRow label="Gas City" description="Teams of coding agents and what they work on" checked={gasCity} onChange={setGasCity} />
        <SwitchRow label="Git & PR / Code views" description="Code flows, code changes, impact, pull request reviews and branch labels" checked={gitViews} onChange={setGitViews} />
        <SwitchRow
          label="Ruflo integration"
          description="What coding agents noted down, in Memory and next to an issue"
          checked={settings.features.ruflo}
          onChange={ruflo => updateSettings({ features: { ...settings.features, ruflo } })}
        />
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
