import { shortcutLabel } from '../../lib/shortcuts'
import { closeHelp, openHelp, topicPage, useHelpStore } from '../../stores/help'
import { HELP_SHEET_ID } from '../help/helpSheetId'
import { useViewTopic } from '../help/useHelp'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'

export function HelpButton() {
  const open = useHelpStore(state => state.open)
  const viewTopic = useViewTopic()
  return (
    <IconButton
      label="Help"
      shortcut={shortcutLabel('help')}
      data-help-button
      aria-expanded={open}
      aria-controls={open ? HELP_SHEET_ID : undefined}
      onClick={() => open ? closeHelp() : openHelp(topicPage(viewTopic))}
      className={open ? 'bg-(--color-surface-hi) text-(--color-fg)' : undefined}
    >
      <Icon name="CircleHelp" size="md" />
    </IconButton>
  )
}
