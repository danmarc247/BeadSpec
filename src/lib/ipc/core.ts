/**
 * Core IPC command bridge — the single internal boundary wrapping `tauri-specta`
 * generated commands (`src/bindings.ts`), own-action tracking, running-work accounting,
 * and automatic Web View companion HTTP transport when opened in a standalone browser.
 */
import { commands as generated } from '../../bindings'
import { isClosing } from '../issueChanges'
import { ownActions } from '../notifications/ownActions'
import { countRunning } from '../runningCommands'
import { wrapWithWebCompanionTransport } from '../ipcTransport'

const transportCommands = wrapWithWebCompanionTransport(generated)

/** The generated commands. Those that close something note it, so it is not reported as news. */
const noted: typeof generated = {
  ...transportCommands,
  changeIssues: (project, issues, change) => {
    const send = () => transportCommands.changeIssues(project, issues, change)
    if (!isClosing(change)) return send()
    return ownActions.duringAll(project, 'issue', issues.map(issue => issue.id), send, result =>
      result.status === 'ok' ? result.data.filter(({ outcome }) => outcome.kind === 'changed').map(({ id }) => id) : [])
  },
  // Undoing "reopen" closes the issue again. Undoing "close" also forgets what was noted then.
  undoIssueChange: (project, change, before, after) => {
    const send = () => transportCommands.undoIssueChange(project, change, before, after)
    if (before.status !== 'closed' && !isClosing(change)) return send()
    return ownActions.duringAll(project, 'issue', [after.id], send, result =>
      result.status === 'ok' && result.data.kind === 'undone' && result.data.now.status === 'closed' ? [after.id] : [])
  },
  runAction: (project, request, token) => {
    const send = () => transportCommands.runAction(project, request, token)
    if (request.action !== 'beads.duplicate' && request.action !== 'beads.supersede') return send()
    return ownActions.duringAll(project, 'issue', request.issues, send, result =>
      result.status === 'ok' && result.data.kind === 'done' ? request.issues : [])
  },
  archiveChange: (project, change, fingerprint, allowUnfinished) =>
    ownActions.during(project, 'plan', change, () => transportCommands.archiveChange(project, change, fingerprint, allowUnfinished)),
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
  result: Promise<{ status: 'ok'; data: T } | { status: 'error'; error: E }>,
): Promise<T> {
  const r = await result
  if (r.status === 'error') throw r.error
  return r.data
}
