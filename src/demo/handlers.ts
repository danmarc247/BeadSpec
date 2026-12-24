import { emit } from '@tauri-apps/api/event'
import type { HealthReport, NotesPlace, ProjectBackendStatus, ProjectCapabilities, WriteResult } from '../bindings'
import {
  EVENTS, FORMULAS, HOME_MEMORY, MEMORY, PROJECTS, PROJECT_PATH, REMOTE_PROJECT, REVIEWS, WSL_PROJECT, hoursAgo,
} from './data'
import { filterTasks } from './filterTasks'
import { createFinishedWork } from './finishedWork'
import { createGasCityHandlers } from './gascity'
import { createGitnexusHandlers } from './gitnexus'
import { createAgentAppHandlers } from './agentApps'
import { createAgentsHandlers } from './agents'
import { createIssueChangeHandlers } from './issueChanges'
import { createLocationHandlers } from './locations'
import { createNeedsYouHandlers } from './needsYou'
import { createToolsHandlers } from './tools'
import { buildDemoProgressOverview } from './progress'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import { toTask, type DemoProject } from './project'
import { createTraceHandlers } from './traceability'
import { createTrackerHandlers } from './trackers'

/**
 * The fake backend. To add a command, add a handler with its name from src/bindings.ts:
 * return the command's result, or call fail() for an error. `() => null` is enough for
 * a command that returns nothing.
 */
export function createHandlers(options: DemoOptions, project: DemoProject): CommandHandlers {
  const { scenario, gascity, gitnexus, openspec, ruflo, needs } = options
  const never = new Promise<never>(() => {})
  const written = (output = ''): WriteResult => ({ optimistic_id: 'demo', output })
  const needsBd = () => { if (scenario === 'bd-missing') fail('bd CLI not found') }
  const needsRuflo = () => { if (ruflo === 'off') fail('ruflo CLI not found') }
  const needsRufloIn = (path: string, place: NotesPlace = 'project') => {
    if (place === 'project' && path.startsWith('ssh://')) fail('Ruflo notes are not available for SSH projects.')
    needsRuflo()
  }
  const memory = { project: MEMORY, home: HOME_MEMORY }
  const needsOpenspec = () => { if (openspec === 'off') fail('The OpenSpec command was not found. Install it with “npm install -g @fission-ai/openspec”, or set its path in Settings.') }
  const needsLocal = (path: string) => { if (path.startsWith('ssh://')) fail('This is not available for projects on another computer') }

  const finishWork = createFinishedWork(options, project)

  let journal = false
  const backendStatus = (): ProjectBackendStatus => ({
    project_path: PROJECT_PATH,
    read_transport: 'http',
    write_transport: 'cli',
    live_update_mode: journal ? 'streaming' : 'disabled',
    journal_enabled: journal,
    historical_coverage: 'History before the journal was enabled is not available.',
    reason: journal ? null : 'The Beads journal is off for this project.',
  })

  const orphan = { pid: 48121, port: 3307, data_dir: `${PROJECT_PATH}/.beads/dolt` }
  const unhealthy: HealthReport = {
    health: { kind: 'port_unbound_but_orphan_running', ...orphan },
    project_path: PROJECT_PATH,
    configured_port: 3307,
    orphans: [{ ...orphan, safety: { decision: 'escalate', reason: 'Clients are connected' } }],
  }

  const capabilities = (): ProjectCapabilities => {
    if (options.has === 'nothing') {
      return { has_beads: false, has_openspec: false, has_gas_city: false, has_gitnexus: false, has_git: true, detected_trackers: [] }
    }
    if (scenario === 'openspec-only') {
      return {
        has_beads: false,
        has_openspec: true,
        has_gas_city: false,
        has_gitnexus: false,
        has_git: false,
        detected_trackers: [],
      }
    }
    if (scenario === 'gascity-only') {
      return {
        has_beads: false,
        has_openspec: false,
        has_gas_city: true,
        has_gitnexus: false,
        has_git: false,
        detected_trackers: [],
      }
    }
    if (scenario === 'beads-only') {
      return {
        has_beads: true,
        has_openspec: false,
        has_gas_city: false,
        has_gitnexus: false,
        has_git: false,
        detected_trackers: ['beads'],
      }
    }
    return {
      has_beads: true,
      has_openspec: options.has !== 'no-openspec',
      has_gas_city: true,
      has_gitnexus: true,
      has_git: true,
      detected_trackers: ['beads'],
    }
  }

  const locations = createLocationHandlers(options, capabilities)
  const cityHandlers = createGasCityHandlers(
    scenario === 'openspec-only' || scenario === 'beads-only' || (options.has === 'nothing' && gascity === 'running') ? 'none' : gascity,
    project,
  )

  return {
    // Projects
    ...locations.handlers,
    listProjects: () => (scenario === 'first-run' ? [] : PROJECTS),
    detectProjectCapabilities: path => locations.capabilitiesOf(path),
    connectProject: async path => {
      if (scenario === 'connecting') return never
      if (scenario === 'connect-error') return fail('server_not_running:3307')
      if (scenario === 'recovery') await emit('dolt-recovery-required', unhealthy)
      return [...PROJECTS, REMOTE_PROJECT, WSL_PROJECT].find(p => p.project_path === path) ?? locations.added.get(path) ?? fail(`No Beads workspace found at ${path}`)
    },
    retryConnectProject: () => PROJECTS[0],
    disconnectProject: () => null,
    listSshCityRigs: () => [REMOTE_PROJECT],
    listWslCityRigs: () => [WSL_PROJECT],
    getWorkspaceContext: () => ({
      branch: 'main', label_branch: 'branch:main', label_worktree: 'worktree:harbor', label_repo: 'repo:harbor',
    }),
    getProjectBackendStatus: backendStatus,
    enableProjectJournal: () => { journal = true; return backendStatus() },
    probeDoltHealth: () => (scenario === 'recovery' ? unhealthy : { ...unhealthy, health: { kind: 'ok' }, orphans: [] }),
    attemptDoltRecovery: (_path, force) =>
      force ? { outcome: 'success', port: 3307 } : { outcome: 'still_unsafe', reason: 'Clients are connected' },
    getStoreHealth: () => ({
      supported: true,
      store_size_kb: 4096,
      issue_count: project.tasks.size,
      needs_gc: false,
      recommended_command: null,
      reason: null,
    }),

    // Issues
    listTasks: async (_path, filters, statusFilter, labelFilter, sortCol, sortDir) => {
      if (scenario === 'loading') return never
      if (scenario === 'error') return fail('connection_failed: connection refused (127.0.0.1:3307)')
      await finishWork()
      const tasks = filterTasks(project.tasks.values(), filters, statusFilter, labelFilter, sortCol, sortDir)
      return { tasks: tasks.map(toTask), total_count: tasks.length, revision: project.revision }
    },
    listReadyIssues: () => {
      if (scenario === 'loading') return never
      if (scenario === 'error') return fail('connection_failed: connection refused (127.0.0.1:3307)')
      return project.ready()
    },
    listTasksPage: (_path, filters, statusFilter, labelFilter, sortCol, sortDir, offset, limit) => {
      if (scenario === 'loading') return never
      if (scenario === 'error') return fail('connection_failed: connection refused (127.0.0.1:3307)')
      return project.queryPage(filters, statusFilter, labelFilter, sortCol, sortDir, offset, limit)
    },
    getTask: (_path, id) => {
      const { worker: _worker, ...detail } = project.get(id)
      return detail
    },
    getTaskSummaries: (_path, ids) => project.summaries(ids),
    getTaskCounts: (_path, labels) => project.counts(labels ?? []),
    getIssueRevision: () => project.revision,
    getTaskHistory: (_path, id) => project.history(id),
    searchTasks: (_path, query) => {
      const filters = { status: [], priority: [], labels: [], search: query }
      return filterTasks(project.tasks.values(), filters, null, null, null, 'asc').slice(0, 20).map(({ id, title, status }) => ({ id, title, status, score: 60 }))
    },
    listWorkerFindings: () => [...project.tasks.values()].flatMap(task => {
      const { id, title, priority, status, created_at, worker_provenance: provenance } = toTask(task)
      return provenance ? [{ issue_id: id, title, priority, status, created_at, ...provenance }] : []
    }),
    createTask: (_path, title, description, priority, type) =>
      written(`Created issue: ${project.create(title, description, priority, type)}`),
    updateTaskField: (_path, id, field, value) => { project.setField(id, field, value); return written() },
    changeTaskStatus: (_path, id, status, force) => {
      const blockers = project.openBlockers(project.get(id))
      if (status === 'closed' && !force && blockers.length > 0) return fail(`blocked by open issues [${blockers.join(', ')}]`)
      project.setField(id, 'status', status)
      return written()
    },
    claimTask: (_path, id) => {
      project.setField(id, 'status', 'in_progress')
      project.setField(id, 'assignee', options.actor)
      return toTask(project.get(id))
    },
    addLabel: (_path, id, label) => { project.addLabel(id, label); return written() },
    removeLabel: (_path, id, label) => { project.removeLabel(id, label); return written() },
    addComment: (_path, id, body) => { project.comment(id, body); return written() },
    deleteTask: (_path, id) => { project.remove(id); return written() },
    linkDependency: (_path, blocked, blocking) => { project.link(blocked, blocking); return written() },
    unlinkDependency: (_path, blocked, blocking) => { project.unlink(blocked, blocking); return written() },

    // bd command output is passed through as text
    bdPreflight: () => { needsBd(); return 'PR Readiness Checklist:\n\n[ ] Tests pass: run your project\'s test suite, linter, and formatter\n[ ] No beads pollution: check .beads/issues.jsonl diff\n\nRun \'bd preflight --check\' to validate automatically.' },
    bdDoctor: () => {
      needsBd()
      if (options.doctor === 'unsupported') {
        return fail(`bd command failed: \n${JSON.stringify({ code: 'proxy.doctor.unsupported', error: 'doctor is not supported in proxied-server mode', mutates: false, reason: 'unimplemented', schema_version: 1 }, null, 2)}`)
      }
      return JSON.stringify({
        checks: [
          { name: 'Installation', status: 'ok', message: '.beads/ directory found' },
          { name: 'Schema', status: 'ok', message: 'Up to date' },
          { name: 'Git Hooks', status: 'warning', message: 'The hooks of Beads are not installed', fix: 'Run: bd hooks install' },
        ],
        overall_ok: true,
      })
    },
    bdLint: () => {
      needsBd()
      const results = ['harbor-4fd', 'harbor-e8m'].map(id => ({
        id, title: project.get(id).title, type: project.get(id).task_type, missing: ['## Acceptance Criteria'], warnings: 1,
      }))
      return JSON.stringify({ total: results.length, issues: results.length, results })
    },
    bdStale: () => { needsBd(); return '[]' },
    bdOrphans: () => {
      needsBd()
      const mentioned = [...project.tasks.values()].filter(task => needs !== 'none' && task.id === 'harbor-k4p' && task.status === 'open')
      return JSON.stringify(mentioned.map(({ id, title, status }) => ({
        issue_id: id, title, status, latest_commit: '4c1f0aa', latest_commit_message: `Read wind data from the harbor office (${id})`,
      })))
    },
    bdFormulaList: () => {
      needsBd()
      return JSON.stringify(scenario === 'empty' ? [] : FORMULAS)
    },
    bdFormulaPour: () => 'Created harbor-w01 and 4 child issues',
    bdHumanList: () => {
      needsBd()
      return JSON.stringify(project.labelled('human').filter(t => t.status !== 'closed').map(({ id, title, description }) => ({ id, title, description })))
    },
    bdHumanRespond: (_projectId, id, body) => { project.comment(id, body); project.setField(id, 'status', 'closed'); return '' },
    bdHumanDismiss: (_projectId, id) => { project.setField(id, 'status', 'closed'); return '' },

    // Ruflo
    rufloVersionProbe: () => { needsRuflo(); return 'ruflo 3.1.0' },
    rufloMemorySearch: path => {
      needsRufloIn(path)
      return memory.project.slice(0, 3).map(({ key, namespace, text }) => ({ key, namespace, preview: `${text.slice(0, 60)}...` }))
    },
    rufloMemoryList: (path, place) => {
      needsRufloIn(path, place)
      return scenario === 'empty' ? [] : memory[place].map(({ text: _text, ...entry }) => entry)
    },
    rufloMemoryFirstLines: (path, place) => {
      needsRufloIn(path, place)
      return memory[place].map(({ key, namespace, text }) => ({ key, namespace, line: text.split('\n')[0] }))
    },
    rufloMemoryText: (path, place, key) => {
      needsRufloIn(path, place)
      return memory[place].find(note => note.key === key)?.text ?? fail(`Ruflo failed: Key not found: ${key}`)
    },
    rufloMemoryStore: (path, key, text) => {
      needsRufloIn(path)
      if (key.includes('|')) fail('Ruflo does not accept | in a key. Put a comma between the parts instead.')
      memory.project = [{ key, namespace: 'default', updated_at: Date.now(), text }, ...memory.project.filter(note => note.key !== key)]
      return null
    },
    rufloMemoryDelete: (path, place, key) => {
      needsRufloIn(path, place)
      memory[place] = memory[place].filter(note => note.key !== key)
      return null
    },
    readRufloEvents: () => { needsRuflo(); return null },
    listSessionSnapshots: () => {
      needsRuflo()
      return ['reservations API', 'login loop', 'nightly audit'].map((name, i) => ({
        id: `session-${i}`, name, created_at: hoursAgo(i * 25), is_auto: i > 0, metadata: '{"tasks": 4}',
      }))
    },
    listReviews: () => REVIEWS,
    getReview: (_path, key) => REVIEWS.find(entry => entry.key === key) ?? fail(`Review not found: ${key}`),

    // Git and Dolt history
    getDoltHistoryForIssue: (_path, id) => [{
      diff_type: 'modified', from_id: id, to_id: id,
      from_title: 'Reject overlaps', to_title: project.get(id).title, from_status: 'open', to_status: 'in_progress',
    }],

    ...createIssueChangeHandlers(options, project),
    ...createTraceHandlers(options, project),
    ...createGitnexusHandlers(
      scenario === 'openspec-only' || scenario === 'gascity-only' || scenario === 'beads-only' ? 'off' : gitnexus,
    ),
    ...createAgentAppHandlers(),
    ...cityHandlers,
    ...createNeedsYouHandlers(options, project, cityHandlers),
    ...createToolsHandlers(options),
    ...createAgentsHandlers(options.agents),

    // Activity
    listRecentEvents: (_path, limit) => (scenario === 'empty' || limit === 0 ? [] : EVENTS.slice(-limit)),

    // OpenSpec
    listChanges: () => (scenario === 'error' ? fail('Could not read openspec/changes') : project.changes),
    listChangeSummaries: () => {
      if (scenario === 'loading') return never
      if (scenario === 'error') return fail('Could not read openspec/changes')
      const depLinks = (slug: string) => slug === 'add-berth-reservations'
        ? { upstream: [{ slug: 'upgrade-postgres', epic_id: 'harbor-c0e' }], downstream: [{ slug: 'offline-tablets', epic_id: 'harbor-q8c' }] }
        : { upstream: [], downstream: [] }
      return {
        revision: project.revision,
        beads_error: null,
        changes: project.changes.filter(info => needs !== 'none' || info.name !== 'board-update-time').map(info => {
          const tasks = info.has_tasks
            ? { state: 'counted' as const, ...project.changeProgress(info.name) }
            : { state: 'missing' as const }
          const issues = project.labelled(`openspec:${info.slug}`)
          const children = issues.filter(t => t.task_type !== 'epic' && t.task_type !== 'feature')
          const epic_id = issues.find(t => t.task_type === 'epic')?.id ?? null
          const beads = epic_id || children.length > 0
            ? {
                state: 'imported' as const,
                done: children.filter(t => t.status === 'closed').length,
                total: children.length,
                epic_id,
                ...depLinks(info.slug),
              }
            : { state: 'not_imported' as const }
          return { info, tasks, beads }
        }),
      }
    },
    readChangeArtifact: (_path, name, artifact) => project.document(name, artifact),
    getChangeProgress: (_path, name) => project.changeProgress(name),
    getChangeBeadsProgress: (_path, slug) => {
      const issues = project.labelled(`openspec:${slug}`)
      const children = issues.filter(t => t.task_type !== 'epic' && t.task_type !== 'feature')
      return {
        done: children.filter(t => t.status === 'closed').length,
        total: children.length,
        epic_id: issues.find(t => t.task_type === 'epic')?.id ?? null,
      }
    },
    getChangeDependencies: (_path, slug) => slug === 'add-berth-reservations'
      ? { upstream: [{ slug: 'upgrade-postgres', epic_id: 'harbor-c0e' }], downstream: [{ slug: 'offline-tablets', epic_id: 'harbor-q8c' }] }
      : { upstream: [], downstream: [] },
    getProgressOverview: (_path, slotStarts, includePlans) => {
      if (scenario === 'loading') return never
      if (scenario === 'error') return fail('connection_failed: could not load project progress')
      const starts = slotStarts.filter((n): n is number => typeof n === 'number')
      const effectiveProgress = options.progress !== 'default'
        ? options.progress
        : scenario === 'openspec-only'
          ? 'no-beads'
          : scenario === 'beads-only' || !includePlans
            ? 'no-openspec'
            : options.progress
      return buildDemoProgressOverview({ ...options, progress: effectiveProgress }, project, starts)
    },
    getEpicReadySnapshot: (_path, epicId) => {
      const label = project.get(epicId).labels.find(l => l.startsWith('openspec:'))
      const children = label ? project.labelled(label).filter(t => t.id !== epicId) : []
      const open = children.filter(t => t.status === 'open')
      return {
        ready: open.filter(t => project.openBlockers(t).length === 0).map(t => t.id),
        blocked: [{ blocker_id: 'harbor-c0e', blocker_title: 'Upgrade to Postgres 18', blocker_status: 'blocked' }],
        paused_task_ids: [],
        total_open: open.length,
        total_in_progress: children.filter(t => t.status === 'in_progress').length,
        source: 'Http',
      }
    },
    runOpenspecValidate: (_path, name) => name === 'upgrade-postgres'
      ? { valid: false, errors: ['ADDED "Supported database version" must include at least one scenario'] }
      : { valid: true, errors: [] },
    listOpenspecValidations: (_path, slug) => [
      { change_slug: slug, valid: false, errors: ['tasks.md: no tasks'], ts_epoch: Date.parse(hoursAgo(55)) / 1000, ts_iso: hoursAgo(55) },
    ],
    recordOpenspecValidation: () => null,
    importChangeToBeads: () => ({ stdout: 'Created epic harbor-z01\nCreated 6 tasks', stderr: '', exit_code: 0 }),
    reconcileOpenspecCheckboxes: () => ({
      changes_scanned: project.changes.filter(c => !c.is_archived).length,
      lines_flipped: 0, lines_already_correct: 14, issues_unmatched: 0, errors: [], differences: [],
    }),
    listPlanDifferences: (_path, change) => (scenario === 'loading' ? never : project.planDifferences(change)),

    ...createTrackerHandlers(options, project),

    // OpenSpec reviews
    readChangeSource: (_path, change) => (scenario === 'loading' ? never : project.specs.source(change)),
    readMainSpecs: () => (scenario === 'loading' ? never : scenario === 'error' ? fail('Could not read openspec/specs') : project.specs.specs()),
    saveRequirement: (path, _change, edit) => { needsLocal(path); return project.specs.save(edit) },
    getSpecReview: (_path, change) => project.specs.review(change),
    updateSpecReview: (_path, change, update) => project.specs.updateReview(change, update),
    getChangePlan: (_path, change) => { needsOpenspec(); return project.specs.plan(change) },
    validateSpecs: (_path, change) => { needsOpenspec(); return project.specs.validate(change) },
    listWorkflowSchemas: path => {
      needsOpenspec()
      needsLocal(path)
      return [
        { name: 'spec-driven', description: 'Proposal, specs, design, then tasks', artifacts: ['proposal', 'specs', 'design', 'tasks'] },
        { name: 'quick-fix', description: 'Specs and tasks for small corrections', artifacts: ['specs', 'tasks'] },
      ]
    },
    createChange: async (path, name, description) => {
      needsOpenspec()
      needsLocal(path)
      project.specs.create(name, description)
      await emit('changes_list_changed', { project: path })
      return null
    },
    previewArchive: (path, change) => { needsOpenspec(); needsLocal(path); return project.specs.previewArchive(change) },
    archiveChange: async (path, change, fingerprint, allowUnfinished) => {
      const archived = project.specs.archive(change, fingerprint, allowUnfinished)
      await emit('changes_list_changed', { project: path })
      return archived
    },

    // Desktop integration
    getShortcutStatus: () => ({ shortcut: 'CmdOrCtrl+Shift+N', available: options.shortcut === 'free' }),
    registerQuickCaptureShortcut: () => null,
    validateBinaryPath: () => null,
  }
}
