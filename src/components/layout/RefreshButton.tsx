import { useQueryClient, useIsFetching } from '@tanstack/react-query'
import clsx from 'clsx'
import { useLiveModeStore } from '../../stores/liveModeStore'
import { IconButton } from '../ui/IconButton'
import { Icon } from '../ui/Icon'
import { shortcutLabel } from '../../lib/shortcuts'

export function RefreshButton() {
  const queryClient = useQueryClient()
  const fetching = useIsFetching()
  const markSynced = useLiveModeStore((s) => s.markSynced)

  const handleRefresh = () => {
    void queryClient.invalidateQueries().then(() => {
      markSynced()
    })
  }

  return (
    <IconButton
      label="Refresh"
      shortcut={shortcutLabel('refresh')}
      onClick={handleRefresh}
      className={clsx(
        'flex items-center px-2.5 py-1 rounded-md text-sm transition-colors',
        fetching > 0
          ? 'text-(--color-accent)'
          : 'text-(--color-fg-muted) hover:text-(--color-fg) hover:bg-(--color-surface-hi)'
      )}
    >
      <Icon
        name="RefreshCw"
        size="md"
        className={clsx(fetching > 0 && 'motion-safe:animate-spin')}
      />
    </IconButton>
  )
}
