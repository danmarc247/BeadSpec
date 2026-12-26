import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getSessionStartHookConfigs } from '../../../ipc'
import { useCopyFeedback } from '../../../lib/usability/useCopyFeedback'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { SettingsGroup } from '../parts'

/**
 * Opt-in non-blocking `SessionStart` hook snippets for Claude Code, Codex, OpenCode,
 * and GitHub Copilot CLI (inspired by SpecTater).
 */
export function SessionStartHooksPanel() {
  const [selected, setSelected] = useState('claude')
  const { copiedKey, copy } = useCopyFeedback()
  const query = useQuery({
    queryKey: ['session-start-hook-configs'],
    queryFn: () => getSessionStartHookConfigs(),
    staleTime: Infinity,
  })

  const configs = query.data ?? []
  if (configs.length === 0) return null
  const current = configs.find(c => c.agent_id === selected) ?? configs[0]

  return (
    <SettingsGroup
      title="SessionStart hooks (optional)"
      note="Surfaces open Needs you decisions and pending OpenSpec reviews when a new coding-agent session starts. Non-blocking and prints nothing when idle."
    >
      <div data-testid="session-start-hooks-panel" className="flex flex-col gap-3 py-2 text-xs">
        <div role="tablist" aria-label="Agent SessionStart hooks" className="flex flex-wrap gap-1.5">
          {configs.map(cfg => (
            <Button
              key={cfg.agent_id}
              role="tab"
              size="xs"
              variant={cfg.agent_id === current.agent_id ? 'primary' : 'secondary'}
              aria-selected={cfg.agent_id === current.agent_id}
              onClick={() => setSelected(cfg.agent_id)}
            >
              {cfg.agent_name}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <code className="font-mono text-2xs text-(--color-fg)">{current.config_path}</code>
            <Badge variant="muted">{current.format}</Badge>
          </div>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => void copy(current.agent_id, current.snippet)}
          >
            {copiedKey === current.agent_id ? 'Copied' : 'Copy hook config'}
          </Button>
        </div>

        <p className="text-(--color-fg-subtle)">{current.note}</p>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <pre tabIndex={0} className="overflow-x-auto rounded-md border border-(--color-border) bg-(--color-bg) p-2.5 font-mono text-2xs text-(--color-fg-muted)">
          {current.snippet}
        </pre>
      </div>
    </SettingsGroup>
  )
}
