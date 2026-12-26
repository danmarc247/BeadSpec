import { useSettings } from '../../../contexts/SettingsContext'
import { AgentsPage } from '../../agents/AgentsPage'
import { SessionSearchSettings } from '../../past-sessions/SessionSearchSettings'
import { SettingsGroup, SwitchRow } from '../parts'
import { SessionStartHooksPanel } from './SessionStartHooksPanel'

export function CodingAgentsPage() {
  const { settings, updateSettings } = useSettings()
  return (
    <>
      <AgentsPage />
      <SettingsGroup>
        <SwitchRow
          label="Follow MCP context"
          description="Let a coding agent on this computer choose which issue, change or view this window shows"
          checked={settings.followMcp}
          onChange={followMcp => updateSettings({ followMcp })}
        />
        <SwitchRow
          label="Read local coding-agent token logs"
          description="Read token and model counters locally from ~/.claude, ~/.codex, and OpenCode for Cost analysis. Off by default; never stores prompt text."
          checked={settings.localAgentCosts}
          onChange={localAgentCosts => updateSettings({ localAgentCosts })}
        />
      </SettingsGroup>
      {settings.advancedMode && <SessionStartHooksPanel />}
      <SessionSearchSettings />
    </>
  )
}
