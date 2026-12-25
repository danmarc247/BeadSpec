import { memo, useMemo } from 'react'
import { useActiveProject } from '../../hooks/useProject'
import { cn } from '../../lib/cn'
import type { OutdatedTool } from '../../lib/toolUpdates'
import { useOutdatedTools } from '../../stores/toolUpdatesStore'
import { openSettingsPage } from '../settings/SettingsDialog'
import { Button } from '../ui/Button'

function describeTools(tools: readonly OutdatedTool[], farBehind: readonly OutdatedTool[]): { label: string; title: string } {
  const details = tools.map(tool => {
    if (tool.installedVersion && tool.latestVersion) return `${tool.name} ${tool.installedVersion} → ${tool.latestVersion}`
    if (tool.installedVersion && tool.minSupportedVersion) return `${tool.name} ${tool.installedVersion} (needs ${tool.minSupportedVersion})`
    return tool.name
  }).join(', ')
  if (farBehind.length > 0) {
    const label = farBehind.length === 1 ? `${farBehind[0].name} outdated` : `${farBehind.length} tools outdated`
    return { label, title: `${details}. Open Tools & Updates.` }
  }
  const label = tools.length === 1 ? `${tools[0].name} update` : `${tools.length} tool updates`
  return { label, title: `${details}. Open Tools & Updates.` }
}

/**
 * Quiet amber indicator in the top bar when a required tool is outdated.
 * Clicking opens Settings → Tools & Updates.
 */
export const OutdatedToolsIndicator = memo(function OutdatedToolsIndicator() {
  const project = useActiveProject()
  const outdated = useOutdatedTools(project)
  const required = useMemo(() => outdated.filter(tool => tool.required), [outdated])
  const farBehind = useMemo(() => required.filter(tool => tool.level === 'far_behind'), [required])

  if (!project || required.length === 0) return null

  const { label, title } = describeTools(required, farBehind)
  const isFarBehind = farBehind.length > 0

  return (
    <Button
      variant="secondary"
      size="xs"
      data-testid="outdated-tools-indicator"
      data-severity={isFarBehind ? 'far_behind' : 'slightly'}
      title={title}
      aria-label={title}
      onClick={() => openSettingsPage('tools')}
      className={cn(
        'gap-1.5',
        isFarBehind && 'border-(--color-warning)/40 bg-(--color-warning-subtle) text-(--color-warning-fg) hover:bg-(--color-warning-subtle)',
      )}
    >
      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-(--color-warning)" />
      <span className="max-lg:sr-only">{label}</span>
    </Button>
  )
})
