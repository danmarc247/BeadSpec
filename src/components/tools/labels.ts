import type { EnvironmentKind, InstallMethod, ToolActionKind, ToolActionOutcome, ToolGroup, ToolStatusKind } from '../../bindings'
import type { BadgeVariant } from '../ui/Badge'
import type { IconName } from '../ui/Icon'

interface BadgeText { variant: BadgeVariant; label: string }

export const STATUS_BADGE: Record<ToolStatusKind, BadgeText> = {
  installed: { variant: 'default', label: 'Installed' },
  up_to_date: { variant: 'success', label: 'Up to date' },
  update_available: { variant: 'info', label: 'Update available' },
  missing: { variant: 'muted', label: 'Not installed' },
  outdated_unsupported: { variant: 'danger', label: 'Too old for BeadSpec+' },
}

export const OUTCOME_BADGE: Record<ToolActionOutcome, BadgeText> = {
  succeeded: { variant: 'success', label: 'Done' },
  failed: { variant: 'danger', label: 'Failed' },
  cancelled: { variant: 'default', label: 'Stopped' },
}

export const METHOD_LABELS: Record<InstallMethod, string> = {
  homebrew: 'installed with Homebrew',
  npm: 'installed with npm',
  bun: 'installed with Bun',
  pnpm: 'installed with pnpm',
  yarn: 'installed with Yarn',
  winget: 'installed with winget',
  scoop: 'installed with Scoop',
  apt: 'installed with apt',
  dnf: 'installed with dnf',
  own: 'installed with its own installer',
  go: 'built with Go',
  binary: 'downloaded directly',
  unknown: 'installed in an unknown way',
}

export const ACTION_LABELS: Record<ToolActionKind, string> = {
  install: 'Install',
  update: 'Update',
  uninstall: 'Uninstall',
  restore: 'Go back',
}

export const GROUPS: ReadonlyArray<{ group: ToolGroup; title: string }> = [
  { group: 'core', title: 'Tools that BeadSpec+ shows' },
  { group: 'helper', title: 'Helper programs' },
  { group: 'requirement', title: 'Needed for other tools' },
  { group: 'agent', title: 'Coding agents' },
  { group: 'agent_environment', title: 'Agent environments' },
]

export function environmentIcon(kind: EnvironmentKind): IconName {
  switch (kind) {
    case 'ssh':
      return 'Server'
    case 'wsl':
      return 'Terminal'
    case 'demo':
      return 'Eye'
    case 'local':
      return 'Laptop'
  }
}
