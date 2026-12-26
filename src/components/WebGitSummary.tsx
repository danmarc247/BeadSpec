import { useQuery } from '@tanstack/react-query'
import { getWebCompanionToken } from '../lib/ipcTransport'
import { createWebTransport } from '../lib/webTransport'
import { useModuleSettingsStore } from '../stores/moduleSettings'
import { Icon } from './ui/Icon'

type GitSummary = { branch: string | null, commit: string | null }

export function WebGitSummary({ projectPath }: { projectPath: string }) {
  const enabled = useModuleSettingsStore(state => state.enableGitCodeViews)
  const token = getWebCompanionToken()
  const { data, isSuccess } = useQuery({
    queryKey: ['web-git-summary', projectPath],
    queryFn: () => createWebTransport({ baseUrl: '', token }).invoke<GitSummary | null>('webGitSummary', { projectPath }),
    enabled: enabled && !!token,
    retry: false,
    gcTime: 0,
    refetchInterval: 60_000,
  })
  if (!enabled || !token || !isSuccess || !data) return null
  return (
    <div role="group" aria-label="Git checkout" className="flex max-w-full items-center gap-2 text-xs text-(--color-fg-muted)">
      <Icon name="GitBranch" size="sm" className="shrink-0" />
      <bdi className="truncate" title={data.branch ?? undefined}>{data.branch ?? 'Detached HEAD'}</bdi>
      {data.commit && <code className="shrink-0 text-(--color-fg-subtle)">{data.commit}</code>}
    </div>
  )
}
