import { useQuery } from '@tanstack/react-query'
import { useNavigationHistory } from '../../hooks/useNavigationHistory'
import { useOpenTask } from '../../hooks/useOpenTask'
import { getTaskSummaries } from '../../ipc'
import { useActiveProject } from '../../hooks/useProject'
import { shortcutLabel } from '../../lib/shortcuts'
import { formatBreadcrumbLabel } from '../../lib/usability/helpers'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'

/** The issues followed to get to this one. Shown only on the issue the trail ends on. */
export function BreadcrumbBar({ taskId }: { taskId: string }) {
  const trail = useNavigationHistory(s => s.trail)
  const project = useActiveProject()
  const { goBack } = useOpenTask()
  const visible = trail.length > 1 && trail[trail.length - 1] === taskId

  // Fetch titles for all trail items in a single batched snapshot read
  const { data: titles = {} } = useQuery<Record<string, string>>({
    queryKey: ['breadcrumb-titles', project, trail.join(',')],
    queryFn: async () => {
      if (!project || !trail.length) return {}
      const ids = [...new Set(trail)]
      const response = await getTaskSummaries(project, ids)
      const entries: Array<[string, string]> = response.tasks.map(t => [t.id, t.title])
      return Object.fromEntries(entries)
    },
    enabled: !!project && visible,
    staleTime: 60_000,
  })

  if (!visible) return null

  // First, ellipsis if more than three, last two. The same issue can be in the
  // trail twice, so crumbs are positions rather than ids.
  const last = trail.length - 1
  const crumbs = trail.length > 3 ? [0, null, last - 1, last] : trail.map((_, i) => i)

  return (
    <nav aria-label="Path to this issue" className="flex items-center gap-1 px-(--space-page-x) py-2 border-b border-(--color-border) bg-(--color-bg)/50 text-xs">
      <IconButton
        label="Back"
        shortcut={shortcutLabel('goBack')}
        onClick={() => goBack()}
        className="mr-1 rounded-sm px-1 text-(--color-fg-subtle) hover:text-(--color-fg-muted)"
      >
        <Icon name="ArrowLeft" size="sm" />
      </IconButton>
      {crumbs.map((index, i) => (
        <span key={index ?? 'gap'} className="flex min-w-0 items-center gap-1">
          {i > 0 && <Icon name="ChevronRight" size="sm" className="flex-shrink-0 text-(--color-fg-subtle)" />}
          {index === null ? (
            <span className="text-(--color-fg-subtle)">…</span>
          ) : index === last ? (
            <span
              aria-current="page"
              title={formatBreadcrumbLabel(trail[index], titles[trail[index]])}
              className="max-w-32 truncate font-medium text-(--color-fg)"
            >
              {titles[trail[index]] ?? trail[index]}
            </span>
          ) : (
            <Button
              variant="ghost"
              size="xs"
              title={formatBreadcrumbLabel(trail[index], titles[trail[index]])}
              aria-label={`Jump to ${formatBreadcrumbLabel(trail[index], titles[trail[index]])}`}
              onClick={() => goBack(index)}
              className="h-auto max-w-32 border-0 px-0 py-0 font-normal text-(--color-fg-subtle) hover:text-(--color-fg-muted)"
            >
              <span className="truncate">{titles[trail[index]] ?? trail[index]}</span>
            </Button>
          )}
        </span>
      ))}
    </nav>
  )
}
