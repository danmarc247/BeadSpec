import { SETTINGS_INDEX } from './settingsIndex'
import type { IconName } from '../../components/ui/Icon'
import { ALL_VIEWS, viewSelectionState, type TopLevelView } from '../../components/layout/viewSelection'
import { isSample } from '../learn/sample'
import type { AppHashState } from '../hashState'
import type { Action, Audience, SimpleAction } from './types'

const VIEW_ACTIONS: Record<TopLevelView, { label: string | Record<Audience, string>; icon: IconName; keywords: string }> = {
  all: { label: 'All issues', icon: 'List', keywords: 'tasks list everything documents' },
  'needs-you': {
    label: { manager: 'Needs you: decisions, questions and stuck work', developer: 'Needs you: questions, stuck and unfinished work' },
    icon: 'Inbox', keywords: 'decisions human answer waiting put off replies',
  },
  focus: { label: 'Focus view: issues assigned to me', icon: 'User', keywords: 'mine my tasks urgent' },
  ready: { label: 'Ready to start: issues nothing blocks', icon: 'CirclePlay', keywords: 'next unblocked' },
  board: { label: 'Board: issues in columns', icon: 'Columns3', keywords: 'kanban cards columns status swimlane' },
  progress: { label: 'Progress: plans, finished work and active work', icon: 'ChartNoAxesColumn', keywords: 'burndown status report' },
  costs: { label: 'Cost analysis: spend, token efficiency and quick wins', icon: 'BarChart3', keywords: 'cost tokens budget spend cache abandoned specs' },
  health: { label: 'Health: checks, formulas, sessions and reviews', icon: 'HeartPulse', keywords: 'doctor' },
  activity: { label: 'Activity: what happened', icon: 'Activity', keywords: 'feed events history' },
  processes: { label: 'Code flows: how the code runs', icon: 'Workflow', keywords: 'gitnexus processes' },
  memory: { label: 'Memory: what agents noted', icon: 'Brain', keywords: 'ruflo' },
  changes: { label: { manager: 'Plans in OpenSpec', developer: 'OpenSpec: changes and specs' }, icon: 'FileText', keywords: 'openspec proposal spec' },
  gascity: { label: 'Gas City: teams of agents', icon: 'Building2', keywords: 'rigs agents' },
  tracker: { label: 'Issue tracker: which outside issue belongs to which bead', icon: 'Link', keywords: 'linear jira github gitlab mapping' },
  'past-sessions': { label: 'Past sessions: what agents said and tried', icon: 'TextSearch', keywords: 'cass history chat transcript conversation claude codex' },
}

const VIEWS: SimpleAction[] = ALL_VIEWS.map(({ id, feature }) => ({
  id: `view.${id}`, group: 'view', level: 'A', undo: 'nothing', module: feature, ...VIEW_ACTIONS[id],
  applies: ({ views }) => views.some(view => view.id === id),
  run: ({ services }) => services.show(viewSelectionState(id)),
}))

/** Pages inside a view. */
function subView(
  view: TopLevelView, id: string, label: string, icon: IconName, state: Partial<AppHashState>,
  module = ALL_VIEWS.find(item => item.id === view)?.feature,
): SimpleAction {
  return {
    id: `view.${view}.${id}`, group: 'view', label, icon, level: 'A', undo: 'nothing', module,
    applies: ({ views }) => views.some(item => item.id === view),
    run: ({ services }) => services.show({ view, ...state }),
  }
}

const city = (tab: string, label: string, icon: IconName) => subView('gascity', tab, label, icon, { gasCityTab: tab, gasCityPack: undefined })

const SUB_VIEWS: SimpleAction[] = [
  {
    ...subView('all', 'changed', 'Issues that changed since you last looked', 'History', { changedOnly: 'on' }),
    keywords: 'unseen unread new', applies: ({ hasBeads, views }) => hasBeads && views.some(({ id }) => id === 'all'),
  },
  subView('health', 'checks', 'Health: checks', 'Stethoscope', { healthTab: 'checks' }),
  subView('health', 'findings', 'Health: worker findings', 'SearchCheck', { healthTab: 'findings' }),
  subView('health', 'formulas', 'Health: formulas', 'FlaskConical', { healthTab: 'formulas' }),
  subView('health', 'sessions', 'Health: sessions', 'History', { healthTab: 'sessions' }, 'ruflo'),
  subView('health', 'reviews', 'Health: reviews', 'ListChecks', { healthTab: 'reviews' }, 'ruflo'),
  subView('changes', 'specs', 'OpenSpec: main specs', 'BookOpen', { openspec: { tab: 'specs' } }),
  subView('changes', 'cleanup', 'OpenSpec: clean up', 'ListChecks', { openspec: { tab: 'cleanup' } }),
  city('overview', 'Gas City: overview', 'LayoutDashboard'),
  city('agents', 'Gas City: agents', 'Bot'),
  city('rigs', 'Gas City: rigs', 'Building'),
  city('convoys', 'Gas City: convoys', 'Truck'),
  city('orders', 'Gas City: orders', 'CalendarClock'),
  city('mail', 'Gas City: mail', 'Mail'),
  city('packs', 'Gas City: packs', 'Package'),
  city('settings', 'Gas City: settings of the city', 'Settings'),
  city('activity', 'Gas City: activity', 'Activity'),
  city('formulas', 'Gas City: formulas', 'Workflow'),
  city('waits', 'Gas City: waits and loops', 'Clock'),
  city('health', 'Gas City: health', 'HeartPulse'),
  city('contexts', 'Gas City: remote cities', 'Globe'),
  city('commands', 'Gas City: all commands', 'SquareTerminal'),
  city('about', 'What is Gas City?', 'CircleHelp'),
]

const settingId = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const setting = (section: string, label: string, keywords: string): SimpleAction => ({
  id: `settings.${settingId(section === label ? section : `${section} ${label}`)}`,
  group: 'settings', label: section === label ? `Settings › ${section}` : `Settings › ${section} › ${label}`,
  icon: 'Settings', keywords, level: 'A', undo: 'nothing',
  run: ({ services }) => services.openSettings(section, section === label ? undefined : label),
})

const SETTINGS: SimpleAction[] = SETTINGS_INDEX.flatMap(({ section, keywords, settings }) => [
  setting(section, section, keywords),
  ...settings.map(({ label, words = '' }) => setting(section, label, words)),
])

export const APP_ACTIONS: readonly Action[] = [
  {
    id: 'create.issue', group: 'create', label: 'New issue', icon: 'Plus', shortcut: 'newIssue', level: 'A',
    undo: { none: 'Close or delete the new issue instead.' }, keywords: 'create task add bug feature epic',
    applies: ({ hasBeads }) => hasBeads,
    unavailable: ({ project }) => (project ? null : 'Open a project first.'),
    run: ({ services }) => services.newIssue(),
  },
  {
    id: 'change.prompt', group: 'app', label: 'Copy a prompt for this change', icon: 'ClipboardCopy', level: 'A', undo: 'nothing',
    module: 'openspec', keywords: 'openspec agent explore draft build claude codex', applies: ({ change }) => change !== null,
    run: ({ services }) => services.showPrompt(),
  },
  {
    id: 'create.codeScan', group: 'create', label: 'Import from a code scan', icon: 'ScanText', level: 'A', undo: 'nothing',
    keywords: 'sarif todo fixme comments codeql semgrep eslint trivy findings scanner issues',
    applies: ({ hasBeads }) => hasBeads,
    unavailable: ({ project }) => (project ? null : 'Open a project first.'),
    run: ({ services }) => services.importCodeScan(),
  },
  ...VIEWS,
  ...SUB_VIEWS,
  {
    id: 'app.undo', group: 'app', label: 'Undo the last change', icon: 'Undo2', shortcut: 'undo', level: 'A', undo: 'nothing',
    keywords: 'revert back',
    applies: ({ hasBeads }) => hasBeads,
    unavailable: ({ canUndo }) => (canUndo ? null : 'Nothing was changed yet that can be undone.'),
    run: ({ services }) => services.undo(),
  },
  {
    id: 'app.seen', group: 'app', label: 'Mark all changes as seen', icon: 'ListChecks', level: 'A', undo: 'nothing',
    keywords: 'read unread new dots since last visit',
    applies: ({ project }) => project !== null,
    run: ({ services }) => services.markAllSeen(),
  },
  { id: 'app.project', group: 'app', label: 'Open another project', icon: 'FolderOpen', level: 'A', undo: 'nothing', keywords: 'switch folder', run: ({ services }) => services.switchProject() },
  { id: 'app.add-project', group: 'app', label: 'Add a project', icon: 'FolderPlus', level: 'A', undo: 'nothing', keywords: 'folder wsl ssh remote gas city connect', run: ({ services }) => services.addProject() },
  { id: 'app.setup', group: 'app', label: 'Set up BeadSpec+', icon: 'WandSparkles', level: 'A', undo: 'nothing', keywords: 'onboarding wizard welcome first start role tools', run: ({ services }) => services.openSetup() },
  { id: 'app.refresh', group: 'app', label: 'Refresh', icon: 'RefreshCw', shortcut: 'refresh', level: 'A', undo: 'nothing', keywords: 'reload', run: ({ services }) => services.refresh() },
  { id: 'app.help', group: 'app', label: 'Help', icon: 'CircleHelp', shortcut: 'help', level: 'A', undo: 'nothing', keywords: 'guide explain glossary words', run: ({ services }) => services.openHelp() },
  ...(isSample() ? [] : [
    { id: 'app.learn', group: 'app', label: 'Learn', icon: 'GraduationCap', level: 'A', undo: 'nothing', keywords: 'introduction tutorial tools explain how beads openspec gas city work together', run: ({ services }) => services.openLearn() },
    { id: 'app.sample', group: 'app', label: 'Try the sample project', icon: 'FlaskConical', level: 'A', undo: 'nothing', keywords: 'demo example harbor test', run: ({ services }) => services.openSample('harbor') },
    { id: 'app.sample.zipbox', group: 'app', label: 'Try the simple sample (ZipBox)', icon: 'FlaskConical', level: 'A', undo: 'nothing', keywords: 'demo example zipbox simple archive zip test', run: ({ services }) => services.openSample('zipbox') },
  ] satisfies Action[]),
  { id: 'app.shortcuts', group: 'app', label: 'Keyboard shortcuts', icon: 'Keyboard', level: 'A', undo: 'nothing', keywords: 'keys help', run: ({ services }) => services.openShortcuts() },
  { id: 'app.settings', group: 'app', label: 'Settings', icon: 'Settings', shortcut: 'settings', level: 'A', undo: 'nothing', keywords: 'preferences options', run: ({ services }) => services.openSettings() },
  { id: 'app.codingAgents', group: 'app', label: 'Set up coding agents', icon: 'Bot', level: 'A', undo: 'nothing', keywords: 'claude codex opencode antigravity pi mcp skill', run: ({ services }) => services.openSettings('Coding agents') },
  { id: 'app.agentEnvironments', group: 'app', label: 'Agent environments: what works with BeadSpec+', icon: 'AppWindow', level: 'A', undo: 'nothing', keywords: 't3 code paseo herdr rex paradev superset openchamber orca open in', run: ({ services }) => services.openSettings('Agent environments') },
  ...SETTINGS,
]
