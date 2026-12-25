import type { EnvironmentEntry, EnvironmentHealth, WorkspaceEnvironmentKind } from '../../bindings'

const SAVED_HOSTS_KEY = 'beadspec:saved-ssh-hosts'

export function loadSavedSshHosts(): string[] {
  try {
    const raw = localStorage.getItem(SAVED_HOSTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  } catch {
    return []
  }
}

export function saveSshHosts(hosts: string[]): string[] {
  const unique = [...new Set(hosts.map(h => h.trim()).filter(Boolean))]
  try {
    localStorage.setItem(SAVED_HOSTS_KEY, JSON.stringify(unique))
  } catch {
    // Ignore storage quota / private mode failures.
  }
  return unique
}

export function environmentKindLabel(kind: WorkspaceEnvironmentKind): string {
  switch (kind) {
    case 'local':
      return 'Local'
    case 'wsl':
      return 'WSL'
    case 'remote_ssh':
      return 'Remote SSH'
    case 'demo':
      return 'Demo'
  }
}

export function formatHealthSummary(health: EnvironmentHealth | undefined): string {
  if (!health) return 'Not checked yet'
  if (health.status === 'reachable') {
    const parts = [health.os, health.arch].filter(Boolean)
    return parts.length > 0 ? `Reachable (${parts.join(' / ')})` : 'Reachable'
  }
  if (health.status === 'unreachable') {
    return health.detail ? `Unreachable: ${health.detail}` : 'Unreachable'
  }
  return 'Unknown'
}

export function groupEnvironments(entries: EnvironmentEntry[]): {
  local: EnvironmentEntry[]
  remote: EnvironmentEntry[]
  demo: EnvironmentEntry[]
} {
  return {
    local: entries.filter(e => e.kind === 'local' || e.kind === 'wsl'),
    remote: entries.filter(e => e.kind === 'remote_ssh'),
    demo: entries.filter(e => e.kind === 'demo'),
  }
}
