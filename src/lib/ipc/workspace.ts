import type {
  ActivityEvent,
  DoltSyncAction,
  DoltSyncResult,
  DoltSyncStatus,
  EnvironmentEntry,
  EnvironmentHealth,
  EpicReadySnapshot,
  MergedOrphan,
  MultiProjectOverview,
  ProjectBackendStatus,
  StoreHealth,
  Task,
  TaskSummariesResponse,
  WebCompanionStatus,
  WorkerFinding,
  WriteResult,
} from '../../bindings'
import { commands, unwrap } from './core'
import { isWebCompanionBrowser } from '../ipcTransport'

export type { ProjectBackendStatus }

export async function getTaskSummaries(projectPath: string, ids: string[]): Promise<TaskSummariesResponse> {
  const limit = 512
  if (ids.length <= limit || !isWebCompanionBrowser()) return unwrap(commands.getTaskSummaries(projectPath, ids))

  // Large dependency graphs can span several requests. Never combine different snapshots.
  const unique = [...new Set(ids)]
  const result = await unwrap(commands.getTaskSummaries(projectPath, unique.slice(0, limit)))
  for (let start = limit; start < unique.length; start += limit) {
    const page = await unwrap(commands.getTaskSummaries(projectPath, unique.slice(start, start + limit)))
    if (page.revision !== result.revision) throw new Error('The project changed while loading dependencies. Refresh to try again.')
    result.tasks.push(...page.tasks)
    result.missing.push(...page.missing)
  }
  return result
}

export function getIssueRevision(projectPath: string): Promise<number> {
  return unwrap(commands.getIssueRevision(projectPath))
}

export function getStoreHealth(projectPath: string): Promise<StoreHealth> {
  return unwrap(commands.getStoreHealth(projectPath))
}

export function listWorkerFindings(projectPath: string): Promise<WorkerFinding[]> {
  return unwrap(commands.listWorkerFindings(projectPath))
}

export function listRecentEvents(projectPath: string, limit: number, sinceTs?: string): Promise<ActivityEvent[]> {
  return unwrap(commands.listRecentEvents(projectPath, limit, sinceTs ?? null))
}

export function getEpicReadySnapshot(projectPath: string, epicId: string): Promise<EpicReadySnapshot> {
  return unwrap(commands.getEpicReadySnapshot(projectPath, epicId))
}

export function claimTask(projectPath: string, taskId: string): Promise<Task> {
  return unwrap(commands.claimTask(projectPath, taskId))
}

export function closeTask(projectPath: string, issueId: string): Promise<WriteResult> {
  return unwrap(commands.updateTaskField(projectPath, issueId, 'status', 'closed'))
}

export function getProjectBackendStatus(projectPath: string): Promise<ProjectBackendStatus> {
  return unwrap(commands.getProjectBackendStatus(projectPath))
}

export function enableProjectJournal(projectPath: string): Promise<ProjectBackendStatus> {
  return unwrap(commands.enableProjectJournal(projectPath))
}

export function listEnvironments(savedHosts: string[] | null = null): Promise<EnvironmentEntry[]> {
  return unwrap(commands.listEnvironments(savedHosts))
}

export function checkEnvironmentHealth(environmentId: string): Promise<EnvironmentHealth> {
  return unwrap(commands.checkEnvironmentHealth(environmentId))
}

export function startWebCompanion(port: number | null = null, bindHost: string | null = '127.0.0.1'): Promise<WebCompanionStatus> {
  return unwrap(commands.startWebCompanion(port, bindHost))
}

export function stopWebCompanion(): Promise<WebCompanionStatus> {
  return unwrap(commands.stopWebCompanion())
}

export function webCompanionStatus(): Promise<WebCompanionStatus> {
  return unwrap(commands.webCompanionStatus())
}

export function listObservedProjects(): Promise<string[]> {
  return unwrap(commands.listObservedProjects())
}

export function addObservedProject(projectPath: string): Promise<string[]> {
  return unwrap(commands.addObservedProject(projectPath))
}

export function removeObservedProject(projectPath: string): Promise<string[]> {
  return unwrap(commands.removeObservedProject(projectPath))
}

export function getMultiProjectOverview(): Promise<MultiProjectOverview> {
  return unwrap(commands.getMultiProjectOverview())
}

export function getDoltSyncStatus(projectPath: string): Promise<DoltSyncStatus> {
  return unwrap(commands.getDoltSyncStatus(projectPath))
}

export function runDoltSync(projectPath: string, action: DoltSyncAction): Promise<DoltSyncResult> {
  return unwrap(commands.runDoltSync(projectPath, action))
}

export function listMergedOrphans(projectPath: string): Promise<MergedOrphan[]> {
  return unwrap(commands.listMergedOrphans(projectPath))
}
