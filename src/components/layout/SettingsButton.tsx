import { openSettingsDialog } from '../settings/SettingsDialog'
import { IconButton } from '../ui/IconButton'
import { Icon } from '../ui/Icon'
import { shortcutLabel } from '../../lib/shortcuts'

export function SettingsButton() {
  return (
    <IconButton
      label="Settings"
      shortcut={shortcutLabel('settings')}
      onClick={() => openSettingsDialog()}
      className="flex items-center px-2.5 py-1 rounded-md text-sm text-(--color-fg-muted) hover:text-(--color-fg) hover:bg-(--color-surface-hi) transition-colors"
    >
      <Icon name="Settings" size="md" />
    </IconButton>
  )
}
