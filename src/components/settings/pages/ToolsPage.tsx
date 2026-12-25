import { AppReleaseCard } from '../../tools/AppReleaseCard'
import { AutoCheckSwitch } from '../../tools/AutoCheckSwitch'
import { ToolManager } from '../../tools/ToolManager'
import { PlatformCommandCenter } from '../../cli/PlatformCommandCenter'
import { SettingsGroup } from '../parts'

export function ToolsPage() {
  return (
    <>
      <AppReleaseCard />
      <SettingsGroup><AutoCheckSwitch /></SettingsGroup>
      {/* The list brings its own space around it. */}
      <div className="-mx-6 -my-4"><ToolManager /></div>
      <SettingsGroup
        title="All platform commands & options"
        note="Browse, preview, inspect live help, or run every command and flag of every supported platform with explicit confirmation."
      >
        <PlatformCommandCenter />
      </SettingsGroup>
    </>
  )
}
