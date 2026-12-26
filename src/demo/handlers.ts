import { emit } from '@tauri-apps/api/event'
import type { EnvironmentEntry, EnvironmentHealth, MultiProjectOverview, NotesPlace, ProjectBackendStatus, ProjectCapabilities, WebCompanionStatus, WriteResult } from '../bindings'
import {
  EVENTS, FORMULAS, HOME_MEMORY, MEMORY, REMOTE_PROJECT, REVIEWS, WSL_PROJECT, demoProjectPath, demoProjects, hoursAgo,
} from './data'
import { filterTasks } from './filterTasks'
import { createCodeScanHandlers } from './codeScan'
import { createExtensionHandlers } from './extensions'
import { createFinishedWork } from './finishedWork'
import { createCliHandlers } from './cli'
import { OPENSPEC_REPORTS, openSpecSetup } from './openspecSetup'
import { createChatHandlers } from './chat'
import { stageCity } from './cityScenes'
import { createGasCityHandlers } from './gascity'
import { createGitnexusHandlers } from './gitnexus'
import { createAgentAppHandlers } from './agentApps'
import { createAgentsHandlers } from './agents'
import { createAgentRunHandlers } from './agentRuns'
import { createFormulaHandlers } from './formulas'
import { createIssueChangeHandlers } from './issueChanges'
import { createLocationHandlers } from './locations'
import { createNeedsYouHandlers } from './needsYou'
import { createSeenHandlers } from './seen'
import { createStoreHandlers } from './stores'
import { createToolActionHandlers } from './toolActions'
import { createToolsHandlers } from './tools'
import { buildDemoProgressOverview } from './progress'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import { toTask, type DemoProject } from './project'
import { createSessionHandlers } from './sessions'
import { createTraceHandlers } from './traceability'
import { similarTitles } from './similarTitles'
import { createTrackerHandlers } from './trackers'
import {
  isProjectViewOnly,
  readProjectPermissions,
  VIEW_ONLY_EXPLANATION,
} from '../lib/projectGovernance'

/**
 * The fake backend. To add a command, add a handler with its name from src/bindings.ts:
 * return the command's result, or call fail() for an error. `() => null` is enough for
 * a command that returns nothing.
 */
export function createHandlers(
  options: DemoOptions,
  project: DemoProject,
  getSettings: () => Record<string, unknown> = () => ({}),
): CommandHandlers {
  const { scenario, gascity, gitnexus, openspec, ruflo, needs } = options
  const never = new Promise<never>(() => {})
  const written = (): WriteResult => ({ output: '' })
  const requireWritable = (projectPath: string) => {
    const projectPermissions = readProjectPermissions(getSettings().projectPermissions)
    if (isProjectViewOnly({ projectPermissions }, projectPath, { sharedServer: scenario === 'shared-server' })) {
      fail(VIEW_ONLY_EXPLANATION)
    }
  }
  const needsBd = () => { if (scenario === 'bd-missing') fail('bd CLI not found') }
  /** For the commands of bd that do not work over a shared server. */
  const needsOwnDatabase = () => {
    needsBd()
    if (scenario === 'shared-server') fail('bd command failed: {"error": "operation \"GetStaleIssues\" not supported by the http backend"}')
  }
  const needsRuflo = () => { if (ruflo === 'off') fail('ruflo CLI not found') }
  const needsRufloIn = (path: string, place: NotesPlace = 'project') => {
    if (place === 'project' && path.startsWith('ssh://')) fail('Ruflo notes are not available for SSH projects.')
    needsRuflo()
  }
  const memory = { project: MEMORY, home: HOME_MEMORY }
  const needsOpenspec = () => { if (openspec === 'off') fail('The OpenSpec command was not found. Install it with “npm install -g @fission-ai/openspec”, or set its path in Settings.') }

  const finishWork = createFinishedWork(options, project)

  const activePath = demoProjectPath(options.sample)
  const sampleProjects = demoProjects(options.sample)
  const repoName = options.sample === 'zipbox' ? 'zipbox' : 'harbor'
  let journal = false
  const backendStatus = (): ProjectBackendStatus => ({
    project_path: activePath,
    read_transport: 'http',
    write_transport: 'cli',
    live_update_mode: journal ? 'streaming' : 'disabled',
    journal_enabled: journal,
    shared_server: scenario === 'shared-server',
    historical_coverage: 'History before the journal was enabled is not available.',
    reason: journal ? null : 'The Beads journal is off for this project.',
  })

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
  const defaultProjectPath = demoProjectPath()
  const observedProjects: string[] = [defaultProjectPath]
  const formatDemoCli = (port: number | null) => {
    const parts = ['beadspec', '--server']
    if (port !== null) parts.push('--port', String(port))
    for (const p of observedProjects) parts.push('--project', p)
    return parts.join(' ')
  }
  let companionState: WebCompanionStatus = {
    running: false,
    bind_addr: null,
    port: null,
    url: null,
    url_with_fragment: null,
    token: null,
    tailscale_command: null,
    ssh_tunnel_command: null,
    ssh_config_snippet: null,
    cli_command: formatDemoCli(null),
    observed_projects: [...observedProjects],
  }
  const cityOption = scenario === 'openspec-only' || scenario === 'beads-only' || (options.has === 'nothing' && gascity === 'running') ? 'none' : gascity
  const cityHandlers = stageCity(cityOption, createGasCityHandlers(cityOption, options.packs, project))

  return {
    ...createChatHandlers(options.chat),

    // Projects
    ...locations.handlers,
    listProjects: () => (scenario === 'first-run' ? [] : options.project === 'remote' ? [REMOTE_PROJECT, ...sampleProjects] : sampleProjects),
    detectProjectCapabilities: path => locations.capabilitiesOf(path),
    connectProject: async path => {
      if (scenario === 'connecting') return never
      if (scenario === 'connect-error') return fail('server_not_running:3307')
      if (scenario === 'shared-server-refused') return fail('bd command failed: Error: getContext: bd serve at https://beads.harbor.example:8443 answered 401 unauthenticated: missing or invalid bearer token')
      return [...sampleProjects, REMOTE_PROJECT, WSL_PROJECT].find(p => p.project_path === path) ?? locations.added.get(path) ?? fail(`No Beads workspace found at ${path}`)
    },
    disconnectProject: () => null,
    listSshCityRigs: () => [REMOTE_PROJECT],
    listWslCityRigs: () => [WSL_PROJECT],
    getWorkspaceContext: () => ({
      branch: 'main', label_branch: 'branch:main', label_worktree: `worktree:${repoName}`, label_repo: `repo:${repoName}`,
    }),
    getProjectBackendStatus: backendStatus,
    enableProjectJournal: () => { journal = true; return backendStatus() },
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
      await finishWork('list')
      const tasks = filterTasks(project.tasks.values(), filters, statusFilter, labelFilter, sortCol, sortDir)
      return { tasks: tasks.map(toTask), total_count: tasks.length, revision: project.revision }
    },
    listReadyIssues: () => {
      if (scenario === 'loading') return never
      if (scenario === 'error') return fail('connection_failed: connection refused (127.0.0.1:3307)')
      return project.ready()
    },
    getTask: (_path, id) => {
      const { worker: _worker, ...detail } = project.get(id)
      return { ...detail, links: project.linksOf(project.get(id)) }
    },
    getTaskSummaries: (_path, ids) => project.summaries(ids),
    getIssueRevision: async () => {
      await finishWork('revision')
      return project.revision
    },
    getTaskHistory: (_path, id) => project.history(id),
    searchTasks: (_path, query) => {
      const filters = { status: [], priority: [], labels: [], search: query }
      return filterTasks(project.tasks.values(), filters, null, null, null, 'asc').slice(0, 20).map(({ id, title, status }) => ({ id, title, status, score: 60 }))
    },
    findSimilarIssues: (_path, title) => similarTitles(title, project.tasks.values()),
    listWorkerFindings: () => [...project.tasks.values()].flatMap(task => {
      const { id, title, priority, status, created_at, worker_provenance: provenance } = toTask(task)
      return provenance ? [{ issue_id: id, title, priority, status, created_at, ...provenance }] : []
    }),
    updateTaskField: (path, id, field, value) => { requireWritable(path); project.setField(id, field, value); return written() },
    claimTask: (path, id) => {
      requireWritable(path)
      project.setField(id, 'status', 'in_progress')
      project.setField(id, 'assignee', options.actor)
      return toTask(project.get(id))
    },
    addLabel: (path, id, label) => { requireWritable(path); project.addLabel(id, label); return written() },
    removeLabel: (path, id, label) => { requireWritable(path); project.removeLabel(id, label); return written() },
    addComment: (path, id, body) => { requireWritable(path); project.comment(id, body); return written() },
    linkDependency: (path, blocked, blocking) => { requireWritable(path); project.link(blocked, blocking); return written() },
    unlinkDependency: (path, blocked, blocking) => { requireWritable(path); project.unlink(blocked, blocking); return written() },

    // bd command output is passed through as text
    bdPreflight: () => { needsBd(); return 'PR Readiness Checklist:\n\n[ ] Tests pass: run your project\'s test suite, linter, and formatter\n[ ] No beads pollution: check .beads/issues.jsonl diff\n\nRun \'bd preflight --check\' to validate automatically.' },
    bdDoctor: () => {
      needsBd()
      if (scenario === 'shared-server') return ''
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
      needsOwnDatabase()
      const results = ['harbor-4fd', 'harbor-e8m'].map(id => ({
        id, title: project.get(id).title, type: project.get(id).task_type, missing: ['## Acceptance Criteria'], warnings: 1,
      }))
      return JSON.stringify({ total: results.length, issues: results.length, results })
    },
    bdStale: () => { needsOwnDatabase(); return '[]' },
    bdOrphans: () => {
      needsOwnDatabase()
      const mentioned = [...project.tasks.values()].filter(task => needs !== 'none' && task.id === 'harbor-k4p' && task.status === 'open')
      return JSON.stringify(mentioned.map(({ id, title, status }) => ({
        issue_id: id, title, status, latest_commit: '4c1f0aa', latest_commit_message: `Read wind data from the harbor office (${id})`,
      })))
    },
    getDoltSyncStatus: () => ({
      has_remote: false,
      remote_name: null,
      summary: 'No Dolt remote configured.',
      raw_output: '',
    }),
    runDoltSync: (path, action) => {
      requireWritable(path)
      needsBd()
      return {
        action,
        succeeded: true,
        summary: action === 'pull' ? 'Already up to date.' : 'Everything up-to-date.',
        raw_output: action === 'pull' ? 'Already up to date.' : 'Everything up-to-date.',
      }
    },
    listMergedOrphans: () => {
      needsOwnDatabase()
      const mentioned = [...project.tasks.values()].filter(task => needs !== 'none' && task.id === 'harbor-k4p' && task.status === 'open')
      return mentioned.map(({ id, title }) => ({
        id,
        title,
        commit_ref: '4c1f0aa',
        detail: `Read wind data from the harbor office (${id})`,
      }))
    },
    bdFormulaList: () => {
      needsBd()
      return JSON.stringify(scenario === 'empty' ? [] : FORMULAS)
    },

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

    // Git and Dolt history
    getDoltHistoryForIssue: (_path, id) => [{
      diff_type: 'modified', from_id: id, to_id: id,
      from_title: 'Reject overlaps', to_title: project.get(id).title, from_status: 'open', to_status: 'in_progress',
    }],

    ...(() => {
      const base = createIssueChangeHandlers(options, project)
      return {
        changeIssues: (path, issues, change) => { requireWritable(path); return base.changeIssues(path, issues, change) },
        undoIssueChange: (path, change, before, after) => { requireWritable(path); return base.undoIssueChange(path, change, before, after) },
        createIssue: (path, issue) => { requireWritable(path); return base.createIssue(path, issue) },
      }
    })(),
    ...(() => {
      const base = createToolActionHandlers(project)
      return {
        ...base,
        runAction: (path, request, token) => { requireWritable(path); return base.runAction(path, request, token) },
        undoAction: (path, entry, token) => { requireWritable(path); return base.undoAction(path, entry, token) },
      }
    })(),
    ...createExtensionHandlers(requireWritable),
    ...createFormulaHandlers(project),
    ...createCodeScanHandlers(options, project),
    ...createCliHandlers(activePath),
    ...createTraceHandlers(options, project),
    ...createGitnexusHandlers(
      scenario === 'openspec-only' || scenario === 'gascity-only' || scenario === 'beads-only' ? 'off' : gitnexus,
    ),
    ...createAgentAppHandlers(options),
    ...cityHandlers,
    ...createNeedsYouHandlers(options, project, cityHandlers),
    ...createSeenHandlers(options, project),
    ...createToolsHandlers(options),
    ...createAgentsHandlers(options.agents),
    ...createAgentRunHandlers(repoName),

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
    getChangeTaskMapping: (_path, slug) => {
      const md = project.document(slug, 'tasks.md')
      const children = project
        .labelled(`openspec:${slug}`)
        .filter(t => t.task_type !== 'epic' && t.task_type !== 'feature')
      const byNum = new Map<string, { id: string; status: string }>()
      let unresolved = 0
      for (const child of children) {
        const labelNum = child.labels.find(l => l.startsWith('task:'))?.slice(5)
        const titleNum = /^\d+(?:\.\d+)+(?=\s|$)/.exec(child.title)?.[0]
        const num = labelNum || titleNum
        if (num) byNum.set(num, { id: child.id, status: child.status })
        else unresolved += 1
      }
      const tasks = md
        .split('\n')
        .map(line => line.trim())
        .flatMap(line => {
          const match = /^- \[([ xX])\] (\d+(?:\.\d+)+)\s*(.*)$/.exec(line)
          if (!match) return []
          const num = match[2]
          const found = byNum.get(num)
          return [{
            num,
            description: match[3].trim(),
            checked: match[1].toLowerCase() === 'x',
            beads_issue_id: found?.id ?? null,
            beads_status: found?.status ?? null,
          }]
        })
      return { tasks, has_legacy_orphans: unresolved > 0 }
    },
    syncMissingBeadsTasks: (path, _slug, _epicId) => {
      requireWritable(path)
      needsBd()
      return { created: [], errors: [] }
    },
    checkSpecCoverage: () => ({
      total: 2,
      pass_selector: 1,
      pass_similarity: 1,
      uncertain: 0,
      fail: 0,
      skip: 0,
      baselined_failures: 0,
      scanned_test_files: 4,
      indexed_tests: 18,
      has_baseline: false,
      rows: [
        {
          id: 'openspec/specs/demo/spec.md::Core::Shows tasks',
          spec_path: 'openspec/specs/demo/spec.md',
          requirement: 'Core',
          scenario: 'Shows tasks',
          verdict: 'pass_selector',
          selector: 'renders task list',
          non_testable_reason: null,
          matched_test: 'renders task list',
          matched_file: 'src/components/task-list/TaskListPanel.test.tsx',
          matched_line: 12,
          score_pct: 100,
          baselined: false,
          detail: 'Linked by explicit openspec-guard selector',
        },
        {
          id: 'openspec/specs/demo/spec.md::Core::Filters by status',
          spec_path: 'openspec/specs/demo/spec.md',
          requirement: 'Core',
          scenario: 'Filters by status',
          verdict: 'pass_similarity',
          selector: null,
          non_testable_reason: null,
          matched_test: 'filters tasks by status',
          matched_file: 'src/components/task-list/TaskListPanel.test.tsx',
          matched_line: 45,
          score_pct: 75,
          baselined: false,
          detail: 'Matched by title similarity (75%)',
        },
      ],
    }),
    buildTaskContextPack: (_path, changeSlug, taskNum, budgetChars) => ({
      change_slug: changeSlug,
      task_num: taskNum,
      budget_chars: budgetChars ?? 8000,
      used_chars: 180,
      requirement_ids: [],
      sections: [
        {
          source: `openspec/changes/${changeSlug}/tasks.md:1`,
          heading: `${changeSlug}/${taskNum}`,
          body: `- [ ] ${taskNum} Demo task`,
        },
      ],
      omitted: [],
      rendered: `-- ${changeSlug}/${taskNum} | openspec/changes/${changeSlug}/tasks.md:1\n- [ ] ${taskNum} Demo task\n`,
    }),
    getSessionStartHookConfigs: () => [
      {
        agent_id: 'claude',
        agent_name: 'Claude Code',
        config_path: '~/.claude/settings.json',
        format: 'json',
        snippet: '{\n  "hooks": {\n    "SessionStart": [{ "hooks": [{ "type": "command", "command": "beadspec-mcp --session-summary" }] }]\n  }\n}',
        note: 'Prints open Needs you items and pending OpenSpec reviews when a Claude Code session starts.',
      },
    ],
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
    previewImport: (_path, change) => (scenario === 'loading' ? never : project.imports.preview(change)),
    runImport: (_path, change, choices) => project.imports.run(change, choices),
    undoImport: (_path, record) => project.imports.undo(record),
    listPlanDifferences: (_path, change) => (scenario === 'loading' ? never : project.imports.differences(change)),

    ...createTrackerHandlers(options, project, requireWritable),
    ...createSessionHandlers(options),

    // OpenSpec reviews
    readChangeSource: (_path, change) => (scenario === 'loading' ? never : project.specs.source(change)),
    readMainSpecs: () => (scenario === 'loading' ? never : scenario === 'error' ? fail('Could not read openspec/specs') : project.specs.specs()),
    saveRequirement: (path, _change, edit) => { requireWritable(path); return project.specs.save(edit) },
    getSpecReview: (_path, change) => project.specs.review(change),
    updateSpecReview: (_path, change, update) => project.specs.updateReview(change, update),
    getChangePlan: (_path, change) => { needsOpenspec(); return project.specs.plan(change) },
    validateSpecs: (_path, scope) => { needsOpenspec(); return project.specs.validate(scope) },
    manageOpenSpec: () => { throw new Error("OpenSpec setup requires a local project.") },
    inspectOpenSpec: (_path, report) => report.startsWith('artifact:') ? project.planning.instructions(report.split(':')[1]) : JSON.stringify(OPENSPEC_REPORTS[report] ?? { message: "Open a local OpenSpec project to inspect its CLI and workspace." }),
    readOpenSpecSetup: () => { needsOpenspec(); return openSpecSetup(options.has !== 'no-openspec') },
    listWorkflowSchemas: () => { needsOpenspec(); return project.planning.schemas() },
    listWorkflowDefinitions: () => { needsOpenspec(); return project.planning.workflows() },
    readPlanningFile: (_path, file) => project.planning.read(file),
    savePlanningFile: async (path, file, text, hash, accepted) => {
      requireWritable(path)
      const answer = project.planning.save(file, text, hash, accepted)
      await emit('changes_list_changed', { project: path })
      return answer
    },
    getProjectSettings: () => project.planning.settings(),
    saveProjectSettings: (_path, form, hash, accepted) => project.planning.saveSettings(form, hash, accepted),
    getChangeDetails: (_path, change) => project.planning.details(change),
    saveChangeDetails: (_path, change, form, hash, accepted) => project.planning.saveDetails(change, form, hash, accepted),
    ...createStoreHandlers(),
    listPresets: () => { needsOpenspec(); return project.specs.presets },
    readLifecycle: () => { needsOpenspec(); return project.specs.lifecycle },
    saveLifecycle: (_path, own, hash) => { needsOpenspec(); return project.specs.saveLifecycle(own, hash) },
    listLifecycleActions: (_path, operation) => { needsOpenspec(); return project.specs.operationActions(operation.operation) },
    importWorkflow: () => fail('Copying a workflow needs the desktop app.'),
    deleteArchivedChanges: async (path, names) => {
      const deleted = names.map(name => ({ name, error: project.specs.deleteArchived(name) ? null : 'There is no such folder in the archive, or it is a link.' }))
      await emit('changes_list_changed', { project: path })
      return deleted
    },
    createChange: async (path, change) => {
      requireWritable(path)
      needsOpenspec()
      project.specs.create(change)
      await emit('changes_list_changed', { project: path })
      return null
    },
    previewArchive: (_path, change) => { needsOpenspec(); return project.specs.previewArchive(change) },
    archiveChange: async (path, change, fingerprint, allowUnfinished) => {
      requireWritable(path)
      needsOpenspec()
      const archived = project.specs.archive(change, fingerprint, allowUnfinished)
      await emit('changes_list_changed', { project: path })
      return archived
    },

    // Desktop integration
    listEnvironments: (savedHosts): EnvironmentEntry[] => {
      const entries: EnvironmentEntry[] = [
        { id: 'local', kind: 'local', label: 'This computer', address: '', source: 'local', default_distro: null, running: true },
      ]
      if (options.wsl !== 'off') {
        entries.push({ id: 'wsl:Ubuntu', kind: 'wsl', label: 'WSL · Ubuntu', address: 'wsl://Ubuntu/', source: 'wsl', default_distro: true, running: true })
      }
      const sshHosts = [...new Set(['build-box', 'staging', ...(savedHosts ?? [])].map(h => h.trim()).filter(Boolean))]
      for (const host of sshHosts) {
        entries.push({
          id: `ssh:${host}`,
          kind: 'remote_ssh',
          label: host,
          address: `ssh://${host}/`,
          source: host === 'build-box' || host === 'staging' ? 'ssh_config' : 'saved',
          default_distro: null,
          running: null,
        })
      }
      entries.push({ id: 'demo', kind: 'demo', label: 'Sample project (Demo)', address: 'demo', source: 'demo', default_distro: null, running: true })
      return entries
    },
    checkEnvironmentHealth: (environmentId): EnvironmentHealth => {
      const checked_at = '2026-12-25T00:00:00Z'
      if (environmentId === 'local') {
        return { id: environmentId, status: 'reachable', os: 'linux', arch: 'x86_64', login_path: '/usr/local/bin:/usr/bin', detail: null, checked_at }
      }
      if (environmentId === 'demo') {
        return { id: environmentId, status: 'reachable', os: 'demo', arch: 'virtual', login_path: null, detail: 'Built-in sample environment.', checked_at }
      }
      if (environmentId.startsWith('wsl:')) {
        return { id: environmentId, status: 'reachable', os: 'Linux', arch: 'x86_64', login_path: '/usr/local/bin:/usr/bin', detail: null, checked_at }
      }
      if (environmentId.startsWith('ssh:')) {
        return { id: environmentId, status: 'reachable', os: 'Linux', arch: 'x86_64', login_path: '/home/dev/.local/bin:/usr/local/bin:/usr/bin', detail: null, checked_at }
      }
      return fail(`Unknown environment '${environmentId}'`)
    },
    startWebCompanion: (port, bindHost): WebCompanionStatus => {
      const host = (bindHost ?? '127.0.0.1').trim()
      if (host !== '127.0.0.1') {
        return fail(`Refused bind address '${host}': companion server must bind strictly to 127.0.0.1`)
      }
      const chosenPort = port && port > 0 ? port : 43173
      const url = `http://127.0.0.1:${chosenPort}`
      const token = 'demo-companion-token-0123456789abcdef'
      companionState = {
        running: true,
        bind_addr: `127.0.0.1:${chosenPort}`,
        port: chosenPort,
        url,
        url_with_fragment: `${url}/observer#token=${token}`,
        token,
        tailscale_command: `tailscale serve --bg ${url}`,
        ssh_tunnel_command: `ssh -N -L ${chosenPort}:127.0.0.1:${chosenPort} <host>`,
        ssh_config_snippet: `LocalForward 127.0.0.1:${chosenPort} 127.0.0.1:${chosenPort}`,
        cli_command: formatDemoCli(chosenPort),
        observed_projects: [...observedProjects],
      }
      return companionState
    },
    stopWebCompanion: (): WebCompanionStatus => {
      companionState = {
        running: false,
        bind_addr: null,
        port: null,
        url: null,
        url_with_fragment: null,
        token: null,
        tailscale_command: null,
        ssh_tunnel_command: null,
        ssh_config_snippet: null,
        cli_command: formatDemoCli(null),
        observed_projects: [...observedProjects],
      }
      return companionState
    },
    webCompanionStatus: (): WebCompanionStatus => ({
      ...companionState,
      cli_command: formatDemoCli(companionState.port),
      observed_projects: [...observedProjects],
    }),
    listObservedProjects: (): string[] => [...observedProjects],
    addObservedProject: (projectPath: string): string[] => {
      const trimmed = projectPath.trim()
      if (!trimmed) return fail('Project path cannot be empty')
      if (!observedProjects.includes(trimmed)) observedProjects.push(trimmed)
      companionState = { ...companionState, observed_projects: [...observedProjects], cli_command: formatDemoCli(companionState.port) }
      return [...observedProjects]
    },
    removeObservedProject: (projectPath: string): string[] => {
      const idx = observedProjects.indexOf(projectPath.trim())
      if (idx >= 0) observedProjects.splice(idx, 1)
      companionState = { ...companionState, observed_projects: [...observedProjects], cli_command: formatDemoCli(companionState.port) }
      return [...observedProjects]
    },
    getMultiProjectOverview: (): MultiProjectOverview => {
      const demoTasks = [...project.tasks.values()]
      const summaries = observedProjects.map((p, index) => {
        const name = p.split('/').filter(Boolean).pop() ?? p
        const isMain = p === defaultProjectPath
        const open = isMain ? demoTasks.filter(t => t.status === 'open').length : 2 + index
        const active = isMain ? demoTasks.filter(t => t.status === 'in_progress').length : 1
        const blocked = isMain ? demoTasks.filter(t => t.status === 'blocked').length : 0
        const closed = isMain ? demoTasks.filter(t => t.status === 'closed').length : 4 + index
        return {
          project_path: p,
          name,
          connected: true,
          has_beads: true,
          has_openspec: true,
          has_gas_city: false,
          has_gitnexus: false,
          open_count: open,
          in_progress_count: active,
          blocked_count: blocked,
          closed_count: closed,
          ready_count: Math.max(0, open - blocked),
          total_count: open + active + blocked + closed,
          revision: 1,
          error: null,
        }
      })
      return {
        projects: summaries,
        total_open: summaries.reduce((sum, item) => sum + item.open_count, 0),
        total_in_progress: summaries.reduce((sum, item) => sum + item.in_progress_count, 0),
        total_blocked: summaries.reduce((sum, item) => sum + item.blocked_count, 0),
        total_closed: summaries.reduce((sum, item) => sum + item.closed_count, 0),
        total_issues: summaries.reduce((sum, item) => sum + item.total_count, 0),
        generated_at: new Date().toISOString(),
      }
    },
    showMainWindow: () => null,
    getShortcutStatus: () => ({ shortcut: 'CmdOrCtrl+Shift+N', available: options.shortcut === 'free' }),
    registerQuickCaptureShortcut: () => null,
    getDiagnosticsReport: () => ({
      app_version: '0.5.0',
      os: 'linux',
      arch: 'x86_64',
      log_lines: ['2026-12-25T05:00:00Z [INFO] Sample diagnostics log entry in demo mode'],
    }),
    openLogFolder: () => fail('Opening the log folder requires the desktop app.'),
    // Knows the usual places only, such as /usr/local/bin/bd.
    validateBinaryPath: (tool, path) => {
      const entered = path.trim()
      if (entered === '' || /^\/(usr\/local|opt\/homebrew|home\/dev\/\.local)\/bin\/[\w-]+$/.test(entered) && entered.endsWith(`/${tool}`)) return null
      if (!entered.startsWith('/')) return fail('Enter the full path of the program.')
      return fail(entered.endsWith('/') ? 'This is a folder. Enter the path of the program in it.' : 'There is no file at this path.')
    },
  }
}
