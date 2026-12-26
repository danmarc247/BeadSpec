// Bridges tauri-specta's typed Result returns to throwing Promises.
// Import 'commands' from here instead of using raw invoke().
import { commands as generated } from './bindings'
import { isClosing } from './lib/issueChanges'
import { ownActions } from './lib/notifications/ownActions'
import { countRunning } from './lib/runningCommands'
import type {
  ActivityEvent,
  AgentApp,
  AgentAppRequest,
  AgentAppsReport,
  ProjectBackendStatus,
  ChangeBeadsProgress,
  ChangeInfo,
  ChangeProgress,
  ChangeSummariesResponse,
  ChangeTaskMapping,
  DoltSyncAction,
  DoltSyncResult,
  DoltSyncStatus,
  EnvironmentEntry,
  EnvironmentHealth,
  EpicReadySnapshot,
  GitnexusAnalyzeProgress,
  GitnexusImpact,
  GitnexusStatus,
  IssueMatch,
  MemoryEntry,
  MemoryLine,
  MergedOrphan,
  MultiProjectOverview,
  NotesPlace,
  ProcessDetail,
  ProcessSummary,
  ReviewEntry,
  ReviewScope,
  SessionSnapshot,
  SessionStartHookConfig,
  SpecCoverageReport,
  SyncMissingResult,
  StoreHealth,
  SymbolDetail,
  Task,
  TaskContextPack,
  TaskSummariesResponse,
  AgentActionKind,
  AgentActionResult,
  AgentId,
  AgentPlan,
  CodingAgentsReport,
  AppRelease,
  ConfirmedAction,
  LatestCheck,
  ProjectToolPins,
  ToolActionResult,
  ToolSetup,
  ToolsEnvironmentReport,
  ValidationHistoryEntry,
  ValidationResult,
  WebCompanionStatus,
  WorkerFinding,
  WriteResult,
} from './bindings'

/** The generated commands. Those that close something note it, so it is not reported as news. */
const noted: typeof generated = {
  ...generated,
  changeIssues: (project, issues, change) => {
    const send = () => generated.changeIssues(project, issues, change)
    if (!isClosing(change)) return send()
    return ownActions.duringAll(project, 'issue', issues.map(issue => issue.id), send, result =>
      result.status === 'ok' ? result.data.filter(({ outcome }) => outcome.kind === 'changed').map(({ id }) => id) : [])
  },
  // Undoing "reopen" closes the issue again. Undoing "close" also forgets what was noted then.
  undoIssueChange: (project, change, before, after) => {
    const send = () => generated.undoIssueChange(project, change, before, after)
    if (before.status !== 'closed' && !isClosing(change)) return send()
    return ownActions.duringAll(project, 'issue', [after.id], send, result =>
      result.status === 'ok' && result.data.kind === 'undone' && result.data.now.status === 'closed' ? [after.id] : [])
  },
  runAction: (project, request, token) => {
    const send = () => generated.runAction(project, request, token)
    if (request.action !== 'beads.duplicate' && request.action !== 'beads.supersede') return send()
    return ownActions.duringAll(project, 'issue', request.issues, send, result =>
      result.status === 'ok' && result.data.kind === 'done' ? request.issues : [])
  },
  archiveChange: (project, change, fingerprint, allowUnfinished) =>
    ownActions.during(project, 'plan', change, () => generated.archiveChange(project, change, fingerprint, allowUnfinished)),
}

/** What a restart would interrupt. The backend reports tools and GitNexus itself (`listRunningWork`). */
const ISSUE = 'An issue is being changed.'
const PLAN = 'An OpenSpec change is being changed.'
const CITY = 'A Gas City is being changed.'
export const commands: typeof generated = countRunning(noted, {
  updateTaskField: ISSUE, addLabel: ISSUE, removeLabel: ISSUE, addComment: ISSUE, linkDependency: ISSUE, unlinkDependency: ISSUE,
  changeIssues: ISSUE, undoIssueChange: ISSUE, createIssue: ISSUE, claimTask: ISSUE, runAction: ISSUE, undoAction: ISSUE,
  answerQuestion: ISSUE, closeQuestion: ISSUE, sendComment: ISSUE,
  startFormula: 'A formula is being started.',
  manageOpenSpec: PLAN, runImport: PLAN, undoImport: PLAN, createChange: PLAN, saveLifecycle: PLAN, importWorkflow: PLAN, deleteArchivedChanges: PLAN, archiveChange: PLAN, saveRequirement: PLAN, updateSpecReview: PLAN,
  savePlanningFile: PLAN, saveProjectSettings: PLAN, saveChangeDetails: PLAN,
  createChangeWorktree: PLAN, removeChangeWorktree: PLAN, startAgentRun: PLAN, stopAgentRun: PLAN,
  runBeadsSetup: 'Beads is being set up.', enableProjectJournal: 'Beads is being set up.',
  runDoltSync: 'Dolt is syncing with its remote.',
  applyCodingAgentChange: 'The settings of a coding agent are being changed.',
  answerCitySession: CITY, replyToCityMail: CITY, sendCityMail: CITY, writeToSession: CITY, changeCity: CITY, powerCity: CITY,
  pauseRemoteCity: CITY, changePackRegistry: CITY, changeCityBinding: CITY, sendCityFormula: CITY, startCityLoop: CITY, configureCityProvider: CITY, submitPackPublish: CITY, accessRemoteCity: CITY, saveCityFormula: CITY, runCityOperation: CITY,
  runCityOrder: CITY, sendIssueToCity: CITY, createCityConvoy: CITY, applyPackChange: CITY, undoPackChange: CITY, savePackToken: CITY, discardPackToken: CITY, runChatAction: CITY,
  rufloMemoryStore: 'A Ruflo note is being saved.', rufloMemoryDelete: 'A Ruflo note is being deleted.',
})

export async function unwrap<T, E>(
  result: Promise<{ status: 'ok'; data: T } | { status: 'error'; error: E }>
): Promise<T> {
  const r = await result
  if (r.status === 'error') throw r.error
  return r.data
}

// Typed OpenSpec IPC helpers
export function listChanges(projectPath: string): Promise<ChangeInfo[]> {
  return unwrap(commands.listChanges(projectPath))
}

export function listChangeSummaries(projectPath: string): Promise<ChangeSummariesResponse> {
  return unwrap(commands.listChangeSummaries(projectPath))
}

export function getTaskSummaries(projectPath: string, ids: string[]): Promise<TaskSummariesResponse> {
  return unwrap(commands.getTaskSummaries(projectPath, ids))
}

export function getIssueRevision(projectPath: string): Promise<number> {
  return unwrap(commands.getIssueRevision(projectPath))
}

export function getStoreHealth(projectPath: string): Promise<StoreHealth> {
  return unwrap(commands.getStoreHealth(projectPath))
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

export function listWorkerFindings(projectPath: string): Promise<WorkerFinding[]> {
  return unwrap(commands.listWorkerFindings(projectPath))
}

export function getGitnexusStatus(projectPath: string): Promise<GitnexusStatus> {
  return unwrap(commands.getGitnexusStatus(projectPath))
}

export function runGitnexusAnalyze(projectPath: string, rebuild: boolean): Promise<GitnexusAnalyzeProgress> {
  return unwrap(commands.runGitnexusAnalyze(projectPath, rebuild))
}

export function listGitnexusProcesses(projectPath: string): Promise<ProcessSummary[]> {
  return unwrap(commands.listGitnexusProcesses(projectPath))
}

export function getGitnexusProcess(projectPath: string, processId: string): Promise<ProcessDetail> {
  return unwrap(commands.getGitnexusProcess(projectPath, processId))
}

export function findIssuesTouchingProcess(projectPath: string, processId: string): Promise<IssueMatch[]> {
  return unwrap(commands.findIssuesTouchingProcess(projectPath, processId))
}

export function getGitnexusSymbol(projectPath: string, symbolId: string): Promise<SymbolDetail> {
  return unwrap(commands.getGitnexusSymbol(projectPath, symbolId))
}

export function runGitnexusImpact(projectPath: string, symbol: string, symbolId: string | null): Promise<GitnexusImpact> {
  return unwrap(commands.runGitnexusImpact(projectPath, symbol, symbolId))
}

export function rufloMemoryList(projectPath: string, place: NotesPlace, limit: number): Promise<MemoryEntry[]> {
  return unwrap(commands.rufloMemoryList(projectPath, place, limit))
}

export function rufloMemoryFirstLines(projectPath: string, place: NotesPlace): Promise<MemoryLine[]> {
  return unwrap(commands.rufloMemoryFirstLines(projectPath, place))
}

export function rufloMemoryText(projectPath: string, place: NotesPlace, note: { key: string; namespace: string }): Promise<string> {
  return unwrap(commands.rufloMemoryText(projectPath, place, note.key, note.namespace))
}

export function rufloMemoryStore(projectPath: string, key: string, value: string): Promise<void> {
  return unwrap(commands.rufloMemoryStore(projectPath, key, value)).then(() => undefined)
}

export function rufloMemoryDelete(projectPath: string, place: NotesPlace, note: { key: string; namespace: string }): Promise<void> {
  return unwrap(commands.rufloMemoryDelete(projectPath, place, note.key, note.namespace)).then(() => undefined)
}

export function listSessionSnapshots(projectPath: string): Promise<SessionSnapshot[]> {
  return unwrap(commands.listSessionSnapshots(projectPath))
}

export function recordOpenspecValidation(projectPath: string, changeSlug: string, resultJson: string): Promise<void> {
  return unwrap(commands.recordOpenspecValidation(projectPath, changeSlug, resultJson)).then(() => undefined)
}

export function listOpenspecValidations(projectPath: string, changeSlug: string): Promise<ValidationHistoryEntry[]> {
  return unwrap(commands.listOpenspecValidations(projectPath, changeSlug))
}

export function listRecentEvents(projectPath: string, limit: number, sinceTs?: string): Promise<ActivityEvent[]> {
  return unwrap(commands.listRecentEvents(projectPath, limit, sinceTs ?? null))
}

export function listReviews(projectPath: string, scope: ReviewScope): Promise<ReviewEntry[]> {
  return unwrap(commands.listReviews(projectPath, scope))
}

export function getEpicReadySnapshot(projectPath: string, epicId: string): Promise<EpicReadySnapshot> {
  return unwrap(commands.getEpicReadySnapshot(projectPath, epicId))
}

export function claimTask(projectPath: string, taskId: string): Promise<Task> {
  return unwrap(commands.claimTask(projectPath, taskId))
}

export type { ProjectBackendStatus } from './bindings'

export function getProjectBackendStatus(projectPath: string): Promise<ProjectBackendStatus> {
  return unwrap(commands.getProjectBackendStatus(projectPath))
}

export function enableProjectJournal(projectPath: string): Promise<ProjectBackendStatus> {
  return unwrap(commands.enableProjectJournal(projectPath))
}

export function inspectTools(targetPath: string | null, check: LatestCheck): Promise<ToolsEnvironmentReport> {
  return unwrap(commands.inspectTools(targetPath, check))
}

export function readProjectToolPins(projectPath: string): Promise<ProjectToolPins> {
  return unwrap(commands.readProjectToolPins(projectPath))
}

export function checkAppRelease(check: LatestCheck): Promise<AppRelease> {
  return unwrap(commands.checkAppRelease(check))
}

export function planToolSetup(targetPath: string | null, toolIds: string[]): Promise<ToolSetup> {
  return unwrap(commands.planToolSetup(targetPath, toolIds))
}

export function downloadAppUpdate(version: string): Promise<boolean> {
  return unwrap(commands.downloadAppUpdate(version))
}

export function cancelAppUpdate(): Promise<boolean> {
  return commands.cancelAppUpdate()
}

export function listRunningWork(): Promise<string[]> {
  return commands.listRunningWork()
}

export function installAppUpdate(version: string): Promise<null> {
  return unwrap(commands.installAppUpdate(version))
}

export function runToolAction(targetPath: string | null, confirmed: ConfirmedAction): Promise<ToolActionResult> {
  return unwrap(commands.runToolAction(targetPath, confirmed))
}

export function cancelToolAction(): Promise<boolean> {
  return commands.cancelToolAction()
}

export function findAgentApps(targetPath: string | null, apps: AgentApp[]): Promise<AgentAppsReport> {
  return unwrap(commands.findAgentApps(targetPath, apps))
}

export function openInAgentApp(app: AgentApp, request: AgentAppRequest): Promise<null> {
  return unwrap(commands.openInAgentApp(app, request))
}

export function inspectCodingAgents(targetPath: string | null): Promise<CodingAgentsReport> {
  return unwrap(commands.inspectCodingAgents(targetPath))
}

export function previewCodingAgentChange(
  targetPath: string | null,
  agentId: AgentId,
  action: AgentActionKind,
  replaceOwn: boolean,
): Promise<AgentPlan> {
  return unwrap(commands.previewCodingAgentChange(targetPath, agentId, action, replaceOwn))
}

export function applyCodingAgentChange(
  targetPath: string | null,
  agentId: AgentId,
  action: AgentActionKind,
  replaceOwn: boolean,
  token: string,
): Promise<AgentActionResult> {
  return unwrap(commands.applyCodingAgentChange(targetPath, agentId, action, replaceOwn, token))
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

export function closeTask(projectPath: string, issueId: string): Promise<WriteResult> {
  return unwrap(commands.updateTaskField(projectPath, issueId, 'status', 'closed'))
}
