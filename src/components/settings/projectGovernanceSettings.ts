import { useCallback } from 'react'
import type { ProjectPermission } from '../../bindings'
import { useSettings } from '../../contexts/SettingsContext'
import { useWebEditor } from '../../hooks/useWebEditor'
import { useActiveProject } from '../../hooks/useProject'
import { useIsSharedServer } from '../../hooks/useProjectBackendStatus'
import { isWebCompanionBrowser } from '../../lib/ipcTransport'
import {
  WEB_EDITOR_EXPLANATION,
  defaultProjectPermission,
  hasExplicitProjectPermission,
  isIntegrationEnabled,
  isRemoteProject,
  lookupProjectKey,
  resolveProjectPermission,
  viewOnlyExplanation,
  type GlobalModuleSwitches,
  type IntegrationId,
  type IntegrationOverrideMode,
  type ProjectExtensionsMap,
  type ProjectIntegrationsMap,
} from '../../lib/projectGovernance'
import type { AppSettings } from '../../stores/settingsStore'

export interface PermissionOption {
  value: ProjectPermission
  label: string
  description: string
}

export const PERMISSION_OPTIONS: readonly PermissionOption[] = [
  {
    value: 'view_only',
    label: 'View only',
    description: 'Reads issues, plans and activity. Blocks edits and mutating commands.',
  },
  {
    value: 'normal',
    label: 'Normal',
    description: 'Allows standard edits and asks for confirmation before risky actions.',
  },
  {
    value: 'full',
    label: 'Full',
    description: 'Allows all operations, including advanced tool actions, with confirmations for destructive steps.',
  },
] as const

export interface IntegrationMeta {
  id: IntegrationId
  label: string
  description: string
}

export const INTEGRATION_META: readonly IntegrationMeta[] = [
  {
    id: 'openspec',
    label: 'OpenSpec',
    description: 'Written plans, specs, change reviews and plan progress.',
  },
  {
    id: 'gascity',
    label: 'Gas City',
    description: 'Teams of coding agents, rigs, sessions and dispatch.',
  },
  {
    id: 'gitnexus',
    label: 'GitNexus',
    description: 'Code flows, impact analysis and index status badge.',
  },
  {
    id: 'ruflo',
    label: 'Ruflo',
    description: 'Agent memory notes, saved sessions and code reviews.',
  },
  {
    id: 'git',
    label: 'Git',
    description: 'Linked commits, pull requests, branch labels and workspace scope.',
  },
  {
    id: 'trackers',
    label: 'Issue trackers',
    description: 'Linear, Jira, GitHub and GitLab issue comparisons.',
  },
] as const

export function permissionLabel(permission: ProjectPermission): string {
  return PERMISSION_OPTIONS.find(option => option.value === permission)?.label ?? 'Normal'
}

/** Returns a new `projectIntegrations` map with one project/integration override updated. */
export function updateProjectIntegrationOverride(
  current: ProjectIntegrationsMap,
  projectPath: string,
  id: IntegrationId,
  mode: IntegrationOverrideMode,
): ProjectIntegrationsMap {
  const existing = { ...(current[projectPath] ?? {}) }
  if (mode === 'inherit') {
    delete existing[id]
  } else {
    existing[id] = mode === 'on'
  }
  const next = { ...current }
  if (Object.keys(existing).length === 0) {
    delete next[projectPath]
  } else {
    next[projectPath] = existing
  }
  return next
}

/** Returns a new `projectExtensions` map with one extension toggled for a project. */
export function updateProjectExtensionEnabled(
  current: ProjectExtensionsMap,
  projectPath: string,
  extensionId: string,
  enabled: boolean,
): ProjectExtensionsMap {
  const existing = { ...(current[projectPath] ?? {}) }
  if (!enabled) {
    delete existing[extensionId]
  } else {
    existing[extensionId] = true
  }
  const next = { ...current }
  if (Object.keys(existing).length === 0) {
    delete next[projectPath]
  } else {
    next[projectPath] = existing
  }
  return next
}

/** Whether a curated extension is enabled for a project (off by default, requires its integration). */
export function isExtensionEnabledForProject(
  settings: Pick<AppSettings, 'features' | 'projectIntegrations' | 'projectExtensions'>,
  projectPath: string | null | undefined,
  extensionId: string,
  requiredIntegration: IntegrationId | null,
  modules?: GlobalModuleSwitches,
  trackerEnabled = false,
): boolean {
  if (!projectPath) return false
  if (requiredIntegration && !isIntegrationEnabled(settings, projectPath, requiredIntegration, modules, trackerEnabled)) {
    return false
  }
  const map = lookupProjectKey(settings.projectExtensions, projectPath)
  return map?.[extensionId] === true
}

export interface ProjectPermissionState {
  project: string | null
  permission: ProjectPermission
  defaultPermission: ProjectPermission
  isViewOnly: boolean
  isExplicit: boolean
  isRemote: boolean
  /** Only the server can grant browser access. */
  isLocked: boolean
  reason: string | null
  setPermission: (next: ProjectPermission) => void
  resetToDefault: () => void
}

/** Full permission state and setters for Settings > Your view (lazy-loaded with SettingsWindow). */
export function useProjectPermission(explicitProject?: string | null): ProjectPermissionState {
  const activeProject = useActiveProject()
  const project = explicitProject !== undefined ? explicitProject : activeProject
  const { settings, updateSettings } = useSettings()
  const sharedServer = useIsSharedServer(project)

  const editor = useWebEditor(project)
  const isRemote = project ? isRemoteProject(project) || sharedServer : false
  const defaultPermission = project ? defaultProjectPermission(project, { sharedServer }) : 'normal'
  const permission = resolveProjectPermission(settings, project, { sharedServer })
  const isExplicit = hasExplicitProjectPermission(settings, project)
  const isViewOnly = project !== null && permission === 'view_only'

  const setPermission = useCallback(
    (next: ProjectPermission) => {
      if (!project) return
      updateSettings({ projectPermissions: { ...settings.projectPermissions, [project]: next } })
    },
    [project, settings.projectPermissions, updateSettings],
  )

  const resetToDefault = useCallback(() => {
    if (!project) return
    const next = { ...settings.projectPermissions }
    delete next[project]
    updateSettings({ projectPermissions: next })
  }, [project, settings.projectPermissions, updateSettings])

  return {
    project,
    permission,
    defaultPermission,
    isViewOnly,
    isExplicit,
    isRemote,
    isLocked: isWebCompanionBrowser(),
    reason: editor ? WEB_EDITOR_EXPLANATION : isViewOnly ? viewOnlyExplanation() : null,
    setPermission,
    resetToDefault,
  }
}
