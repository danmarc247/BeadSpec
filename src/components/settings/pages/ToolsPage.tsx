import { AppReleaseCard } from '../../tools/AppReleaseCard'
import { AutoCheckSwitch } from '../../tools/AutoCheckSwitch'
import { ToolManager } from '../../tools/ToolManager'
import { SettingsGroup } from '../parts'

export function ToolsPage() {
  return (
    <>
      <AppReleaseCard />
      <SettingsGroup><AutoCheckSwitch /></SettingsGroup>
      {/* The list brings its own space around it. */}
      <div className="-mx-6 -my-4"><ToolManager /></div>
    </>
  )
}
