import type { commands } from '../bindings'

/** A part of the app that can be switched off. */
export type Part = 'openspec' | 'gascity' | 'git' | 'ruflo' | 'tracker' | 'environments' | 'sessions'

const all = <Name extends keyof typeof commands>(parts: readonly Part[], names: readonly Name[]) =>
  Object.fromEntries(names.map(name => [name, parts])) as Record<Name, readonly Part[]>

/**
 * The parts that each command needs. While one of them is off, the command may not be called:
 * tests/ui/off.ui.ts. A new command has to be added here, or `bun run typecheck` fails.
 */
export const COMMAND_PARTS: Record<keyof typeof commands, readonly Part[]> = {
  ...all([], [
    'updateTaskField', 'addLabel', 'removeLabel', 'addComment', 'linkDependency', 'unlinkDependency',
    'changeIssues', 'undoIssueChange', 'createIssue', 'connectProject', 'detectProjectCapabilities',
    'getProjectBackendStatus', 'enableProjectJournal', 'disconnectProject', 'listProjects', 'pickFolder',
    'checkProjectLocation', 'lookAtEnvironment', 'listSshHosts', 'listWslDistributions', 'listEnvironments',
    'checkEnvironmentHealth', 'startWebCompanion', 'stopWebCompanion', 'webCompanionStatus',
    'listObservedProjects', 'addObservedProject', 'removeObservedProject', 'getMultiProjectOverview', 'previewBeadsSetup',
    'runBeadsSetup', 'listTasks', 'listReadyIssues', 'getTask', 'getTaskSummaries', 'getIssueRevision',
    'getTaskHistory', 'searchTasks', 'listWorkerFindings', 'getStoreHealth', 'bdDoctor', 'bdLint', 'bdStale',
    'bdFormulaList', 'getDoltSyncStatus', 'runDoltSync', 'getDoltHistoryForIssue', 'listRecentEvents', 'getNeedsYou', 'listWaitingWork',
    'listReplies', 'answerQuestion', 'closeQuestion', 'sendComment', 'getProgressOverview', 'getEpicReadySnapshot',
    'claimTask', 'getShortcutStatus', 'registerQuickCaptureShortcut', 'validateBinaryPath', 'getDiagnosticsReport',
    'openLogFolder', 'inspectCodingAgents',
    'previewCodingAgentChange', 'applyCodingAgentChange', 'inspectTools', 'readProjectToolPins', 'checkAppRelease', 'planToolSetup', 'downloadAppUpdate', 'cancelAppUpdate', 'listRunningWork', 'installAppUpdate', 'runToolAction',
    'cancelToolAction', 'runExtensionAction', 'getUnseenIssues', 'markSeen', 'markAllSeen', 'undoMarkAllSeen', 'noteVisit',
    'runAction', 'undoAction', 'listUndo', 'readFormula', 'previewFormula', 'startFormula', 'findEditors',
    'openInEditor',
    // The branch and the folder of the project, for the labels of a new issue.
    'getWorkspaceContext',
    // For Gas City and for OpenSpec. The first argument says for which.
    'listCliCommands', 'listPackCommands', 'previewCliCommand', 'runCliCommand', 'openCliInTerminal', 'cancelCliCommand', 'readCliHelp',
    'findSimilarIssues', 'pickScanFile', 'readCodeScan', 'importCodeFindings', 'showMainWindow', 'listLocalAgentCosts',
  ]),
  ...all(['openspec'], [
    'listChanges', 'listChangeSummaries', 'readChangeArtifact', 'getChangeProgress', 'getChangeBeadsProgress',
    'getChangeTaskMapping', 'syncMissingBeadsTasks', 'checkSpecCoverage', 'buildTaskContextPack', 'getSessionStartHookConfigs',
    'runOpenspecValidate', 'previewImport', 'runImport', 'undoImport', 'listPlanDifferences', 'readChangeSource',
    'readMainSpecs', 'saveRequirement', 'getSpecReview', 'getUnseenPlans',
    'updateSpecReview', 'getChangePlan', 'validateSpecs', 'listWorkflowSchemas', 'inspectOpenSpec', 'manageOpenSpec', 'readOpenSpecSetup', 'createChange', 'importWorkflow', 'deleteArchivedChanges', 'listPresets', 'readLifecycle', 'saveLifecycle', 'listLifecycleActions', 'previewArchive',
    'archiveChange', 'getPlanningHome', 'choosePlanningStore', 'readOpenSpecPlaces',
    'readPlanningFile', 'savePlanningFile', 'getProjectSettings', 'saveProjectSettings', 'getChangeDetails', 'saveChangeDetails', 'listWorkflowDefinitions',
    'listChangeWorktrees', 'createChangeWorktree', 'removeChangeWorktree',
    'listAgentRuns', 'startAgentRun', 'answerAgentRun', 'stopAgentRun', 'getAgentRunLog',
  ]),
  ...all(['gascity'], [
    'getGasCityContext', 'listGasCities', 'getCityOverview', 'listCityAgents', 'listCityRigs', 'listCityConvoys',
    'getCityConvoy', 'listCityOrders', 'listCityMail', 'listCityActivity', 'getCityUsage', 'listCityRuns', 'listCityFormulas', 'startCityLoop', 'configureCityProvider', 'submitPackPublish', 'accessRemoteCity', 'sendCityFormula', 'readCityFormulaSource', 'saveCityFormula', 'watchCityStream', 'listRemoteCities', 'readRemoteCity', 'pauseRemoteCity', 'changePackRegistry', 'previewPackPublish', 'listExternalChat', 'readExternalMessages', 'changeCityBinding', 'changeExternalGroup', 'readCityReport', 'runCityOperation', 'startCitySession', 'listCityProviders',
    'checkCityProviders', 'openProviderSignIn', 'setProviderDefaults', 'createCityAgent', 'listCityReminders', 'listSessionHelpers', 'readSessionHelper', 'cloneCityRig',
    'getCitySettings', 'listPackAccess', 'savePackToken', 'discardPackToken', 'getRegistryAccount', 'getPublishRequest',
    'getCityNeeds', 'getSessionQuestion', 'answerCitySession', 'replyToCityMail', 'markCityMail', 'listSshCityRigs',
    'listWslCityRigs',
    'inspectCityChat', 'inspectCityGithub', 'saveSlackValues', 'deleteSlackValues', 'previewChatAction', 'runChatAction',
    'listCityPacks', 'getPackCatalogue', 'readPackContents', 'previewPackChange', 'applyPackChange',
    'undoPackChange', 'planCityDispatch', 'getDispatchTargets', 'createCityConvoy', 'sendIssueToCity',
    'lookAtSession', 'changeCity', 'writeToSession', 'sendCityMail', 'powerCity', 'runCityOrder', 'lookAtRun',
    'listOrderArguments', 'listCityLoops', 'listCityWaits', 'listCityStranded', 'listRunCosts', 'validateCityFormula', 'deleteCityFormula',
    'previewCityFormula', 'listCityFormulaRuns', 'inspectGasCityMachine', 'checkCity', 'readCityTrace',
  ]),
  ...all(['git'], [
    'bdPreflight', 'bdOrphans', 'listMergedOrphans', 'getGitRefsForIssue', 'listLinkedCommits', 'listLinkedPullRequests', 'getCommitFiles',
    'getCommitFilePatch', 'getPullRequestDiff', 'getGithubRepository', 'getGitnexusStatus', 'runGitnexusAnalyze',
    'listGitnexusProcesses', 'getGitnexusProcess', 'findIssuesTouchingProcess', 'getGitnexusSymbol',
    'runGitnexusImpact', 'lookupSymbols',
  ]),
  ...all(['ruflo'], [
    'rufloMemorySearch', 'rufloMemoryList', 'rufloMemoryFirstLines', 'rufloMemoryText', 'rufloMemoryStore',
    'rufloMemoryDelete', 'rufloVersionProbe', 'listSessionSnapshots', 'readRufloEvents', 'listReviews',
  ]),
  // The history of these results is kept in Ruflo.
  ...all(['openspec', 'ruflo'], ['recordOpenspecValidation', 'listOpenspecValidations']),
  ...all(['tracker'], [
    'inspectTrackerConnection', 'saveTrackerToken', 'forgetTrackerToken', 'listTrackerBeads', 'readTrackerIssues',
    'stopTrackerReading', 'previewTrackerSync', 'runTrackerSync',
  ]),
  ...all(['environments'], ['findAgentApps', 'openInAgentApp']),
  ...all(['sessions'], ['getCassStatus', 'searchSessions', 'readSessionMessages', 'buildSessionIndex']),
  ...all(['git', 'sessions'], ['findCommits']),
}

const wireName = (name: string) => name.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)

/** The commands that need a part, as they are called. */
export const commandsOf = (part: Part): string[] =>
  Object.entries(COMMAND_PARTS).filter(([, parts]) => parts.includes(part)).map(([name]) => wireName(name))
