import type {
  ChangeBeadsProgress,
  ChangeInfo,
  ChangeProgress,
  ChangeSummariesResponse,
  ChangeTaskMapping,
  SessionStartHookConfig,
  SpecCoverageReport,
  SyncMissingResult,
  TaskContextPack,
  ValidationHistoryEntry,
  ValidationResult,
} from '../../bindings'
import { commands, unwrap } from './core'

export function listChanges(projectPath: string): Promise<ChangeInfo[]> {
  return unwrap(commands.listChanges(projectPath))
}

export function listChangeSummaries(projectPath: string): Promise<ChangeSummariesResponse> {
  return unwrap(commands.listChangeSummaries(projectPath))
}

export function readChangeArtifact(projectPath: string, change: string, artifact: string): Promise<string> {
  return unwrap(commands.readChangeArtifact(projectPath, change, artifact))
}

export function getChangeProgress(projectPath: string, change: string): Promise<ChangeProgress> {
  return unwrap(commands.getChangeProgress(projectPath, change))
}

export function getChangeBeadsProgress(projectPath: string, changeSlug: string): Promise<ChangeBeadsProgress> {
  return unwrap(commands.getChangeBeadsProgress(projectPath, changeSlug))
}

export function getChangeTaskMapping(projectPath: string, changeSlug: string): Promise<ChangeTaskMapping> {
  return unwrap(commands.getChangeTaskMapping(projectPath, changeSlug))
}

export function syncMissingBeadsTasks(projectPath: string, changeSlug: string, epicId: string): Promise<SyncMissingResult> {
  return unwrap(commands.syncMissingBeadsTasks(projectPath, changeSlug, epicId))
}

export function checkSpecCoverage(projectPath: string, changeSlug: string | null = null): Promise<SpecCoverageReport> {
  return unwrap(commands.checkSpecCoverage(projectPath, changeSlug))
}

export function buildTaskContextPack(
  projectPath: string,
  changeSlug: string,
  taskNum: string,
  budgetChars: number | null = null,
): Promise<TaskContextPack> {
  return unwrap(commands.buildTaskContextPack(projectPath, changeSlug, taskNum, budgetChars))
}

export function getSessionStartHookConfigs(): Promise<SessionStartHookConfig[]> {
  return unwrap(commands.getSessionStartHookConfigs())
}

export function runOpenspecValidate(projectPath: string, change: string): Promise<ValidationResult> {
  return unwrap(commands.runOpenspecValidate(projectPath, change))
}

export function recordOpenspecValidation(projectPath: string, changeSlug: string, resultJson: string): Promise<void> {
  return unwrap(commands.recordOpenspecValidation(projectPath, changeSlug, resultJson)).then(() => undefined)
}

export function listOpenspecValidations(projectPath: string, changeSlug: string): Promise<ValidationHistoryEntry[]> {
  return unwrap(commands.listOpenspecValidations(projectPath, changeSlug))
}
