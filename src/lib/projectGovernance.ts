import type { ProjectPermission } from '../bindings'
import { isWebCompanionBrowser } from './ipcTransport'
import { isRecord } from './isRecord'
import type { PersistedModuleSettings } from '../stores/moduleSettings'
import type { AppSettings } from '../stores/settingsStore'

export type { ProjectPermission }

export const PROJECT_PERMISSIONS: readonly ProjectPermission[] = ['view_only', 'normal', 'full'] as const

/** Calm explanation shown in the UI and returned by the backend when writes are blocked. */
export const VIEW_ONLY_EXPLANATION =
  'This project is set to View only. Change its permission in Project settings to make edits.'

export const WEB_VIEW_EXPLANATION =
  'This link does not allow this action. Use the BeadSpec+ app or a terminal.'

export const WEB_EDITOR_EXPLANATION =
  'You can create and edit individual issues, change status, priority, assignee and labels, comment, and answer questions in Needs you. Other changes require the desktop app.'

/** Explains the default restriction for commands outside the browser editor’s scope. */
export function viewOnlyExplanation(): string {
  return isWebCompanionBrowser() ? WEB_VIEW_EXPLANATION : VIEW_ONLY_EXPLANATION
}

export const INTEGRATION_IDS = ['openspec', 'gascity', 'gitnexus', 'ruflo', 'git', 'trackers'] as const
export type IntegrationId = (typeof INTEGRATION_IDS)[number]

export type IntegrationOverrideMode = 'inherit' | 'on' | 'off'

export type ProjectPermissionsMap = Record<string, ProjectPermission>
export type ProjectIntegrationsMap = Record<string, Partial<Record<IntegrationId, boolean>>>
export type ProjectExtensionsMap = Record<string, Record<string, boolean>>

/**
 * Returns true for remote project addresses (`ssh://`, `http://`, `https://`).
 * Local paths and WSL paths (`\\wsl.localhost\...`, `\\wsl$\...`, `wsl://...`) return false.
 */
export function isRemoteProject(projectPath: string): boolean {
  const trimmed = projectPath.trim().toLowerCase()
  return trimmed.startsWith('ssh://') || trimmed.startsWith('http://') || trimmed.startsWith('https://')
}

export interface PermissionContext {
  /** True when the project is joined to a remote shared Beads server (`bd connect`). */
  sharedServer?: boolean
}

/** Default permission for a project before the user saves an explicit choice. */
export function defaultProjectPermission(
  projectPath: string,
  context?: PermissionContext,
): ProjectPermission {
  return isRemoteProject(projectPath) || context?.sharedServer ? 'view_only' : 'normal'
}

export function lookupProjectKey<T>(map: Record<string, T> | undefined, projectPath: string): T | undefined {
  if (!map) return undefined
  if (Object.prototype.hasOwnProperty.call(map, projectPath)) return map[projectPath]
  const trimmed = projectPath.replace(/[\\/]+$/, '')
  if (trimmed && trimmed !== projectPath && Object.prototype.hasOwnProperty.call(map, trimmed)) {
    return map[trimmed]
  }
  return undefined
}

export function isProjectPermission(value: unknown): value is ProjectPermission {
  return typeof value === 'string' && (PROJECT_PERMISSIONS as readonly string[]).includes(value)
}

export function isIntegrationId(value: string): value is IntegrationId {
  return (INTEGRATION_IDS as readonly string[]).includes(value)
}

/** Effective permission for a project path: the explicit setting, or the default. In the Web View always View only. */
export function resolveProjectPermission(
  settings: Pick<AppSettings, 'projectPermissions'>,
  projectPath: string | null | undefined,
  context?: PermissionContext,
): ProjectPermission {
  if (!projectPath) return 'normal'
  if (isWebCompanionBrowser()) return 'view_only'
  const explicit = lookupProjectKey(settings.projectPermissions, projectPath)
  if (isProjectPermission(explicit)) return explicit
  return defaultProjectPermission(projectPath, context)
}

/** Whether an explicit permission override has been saved for this project. */
export function hasExplicitProjectPermission(
  settings: Pick<AppSettings, 'projectPermissions'>,
  projectPath: string | null | undefined,
): boolean {
  if (!projectPath) return false
  return isProjectPermission(lookupProjectKey(settings.projectPermissions, projectPath))
}

export function isProjectViewOnly(
  settings: Pick<AppSettings, 'projectPermissions'>,
  projectPath: string | null | undefined,
  context?: PermissionContext,
): boolean {
  return resolveProjectPermission(settings, projectPath, context) === 'view_only'
}

export type GlobalModuleSwitches = Partial<
  Pick<PersistedModuleSettings, 'enableOpenSpec' | 'enableGasCity' | 'enableGitCodeViews'>
>

/** Global switch value for an integration, before applying per-project overrides. */
export function getGlobalIntegrationEnabled(
  settings: Pick<AppSettings, 'features'>,
  id: IntegrationId,
  modules?: GlobalModuleSwitches,
  trackerEnabled = false,
): boolean {
  switch (id) {
    case 'openspec':
      return settings.features.openspec && (modules?.enableOpenSpec ?? true)
    case 'gascity':
      return modules?.enableGasCity ?? true
    case 'gitnexus':
      return modules?.enableGitCodeViews ?? true
    case 'ruflo':
      return settings.features.ruflo
    case 'git':
      return modules?.enableGitCodeViews ?? true
    case 'trackers':
      return trackerEnabled
  }
}

/** Per-project override value (`inherit` when no override is saved for this project). */
export function getIntegrationOverride(
  settings: Pick<AppSettings, 'projectIntegrations'>,
  projectPath: string | null | undefined,
  id: IntegrationId,
): IntegrationOverrideMode {
  if (!projectPath) return 'inherit'
  const overrides = lookupProjectKey(settings.projectIntegrations, projectPath)
  const value = overrides?.[id]
  if (value === true) return 'on'
  if (value === false) return 'off'
  return 'inherit'
}

/**
 * Effective visibility for an integration in a project: combines the global switch with
 * any per-project override saved in `settings.projectIntegrations`.
 */
export function isIntegrationEnabled(
  settings: Pick<AppSettings, 'features' | 'projectIntegrations'>,
  projectPath: string | null | undefined,
  id: IntegrationId,
  modules?: GlobalModuleSwitches,
  trackerEnabled = false,
): boolean {
  if (projectPath) {
    const overrides = lookupProjectKey(settings.projectIntegrations, projectPath)
    const override = overrides?.[id]
    if (typeof override === 'boolean') return override
  }
  return getGlobalIntegrationEnabled(settings, id, modules, trackerEnabled)
}

/** Sanitize persisted `projectPermissions` loaded from settings.json. */
export function readProjectPermissions(raw: unknown): ProjectPermissionsMap {
  if (!isRecord(raw)) return {}
  const result: ProjectPermissionsMap = {}
  for (const [project, value] of Object.entries(raw)) {
    if (project.trim() && isProjectPermission(value)) result[project] = value
  }
  return result
}

/** Sanitize persisted `projectIntegrations` loaded from settings.json. */
export function readProjectIntegrations(raw: unknown): ProjectIntegrationsMap {
  if (!isRecord(raw)) return {}
  const result: ProjectIntegrationsMap = {}
  for (const [project, value] of Object.entries(raw)) {
    if (!project.trim() || !isRecord(value)) continue
    const entry: Partial<Record<IntegrationId, boolean>> = {}
    for (const [id, enabled] of Object.entries(value)) {
      if (isIntegrationId(id) && typeof enabled === 'boolean') entry[id] = enabled
    }
    if (Object.keys(entry).length > 0) result[project] = entry
  }
  return result
}

/** Sanitize persisted `projectExtensions` loaded from settings.json. */
export function readProjectExtensions(raw: unknown): ProjectExtensionsMap {
  if (!isRecord(raw)) return {}
  const result: ProjectExtensionsMap = {}
  for (const [project, value] of Object.entries(raw)) {
    if (!project.trim() || !isRecord(value)) continue
    const entry: Record<string, boolean> = {}
    for (const [id, enabled] of Object.entries(value)) {
      if (id.trim() && typeof enabled === 'boolean') entry[id] = enabled
    }
    if (Object.keys(entry).length > 0) result[project] = entry
  }
  return result
}
