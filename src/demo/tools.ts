import type {
  AppRelease, ConfirmedAction, InstallMethod, LatestCheck, ToolActionKind, ToolActionPlan, ToolActionResult, ToolGroup, ToolStatus,
  ToolsEnvironmentReport, UpdateWarning,
} from '../bindings'
import { emit } from '@tauri-apps/api/event'
import { NOW } from './data'
import { fail } from './ipc'
import type { DemoOptions } from './options'

function demoEnvironmentLabel(targetPath: string | null): string {
  if (targetPath?.startsWith('ssh://')) {
    const rest = targetPath.slice('ssh://'.length)
    const host = rest.split('/')[0] || 'remote'
    return `Demo · SSH · ${host} (read-only)`
  }
  if (targetPath && (targetPath.startsWith('\\\\wsl.localhost\\') || targetPath.startsWith('wsl://'))) {
    const distro = targetPath.startsWith('wsl://')
      ? targetPath.slice('wsl://'.length).split('/')[0]
      : targetPath.slice('\\\\wsl.localhost\\'.length).split('\\')[0]
    return `Demo · WSL · ${distro || 'Ubuntu'} (read-only)`
  }
  return 'Demo (read-only)'
}

interface DemoTool {
  id: string
  name: string
  binary: string
  group: ToolGroup
  description: string
  /** Repository, or the whole address of the release notes. */
  home: string
  path?: string
  version?: string
  latest: string
  minimum?: string
  method: InstallMethod
  label: string
  /** Texts of the commands; without one, BeadSpec+ has none. */
  commands?: Partial<Record<ToolActionKind, string>>
  /** Why there is no update command, and the official one. */
  byHand?: [reason: string, command: string]
  notes?: Partial<Record<ToolActionKind, string[]>>
  selfUpdate?: string
  running?: string
  warnings?: UpdateWarning[]
  previous?: string
}

const KEPT = 'This removes only the program. Your projects, issues, plans and settings stay.'
const BREW_KEPT = 'Homebrew also removes programs that it installed only for this one, which can include Beads (bd) and Dolt.'
const CAN_GO_BACK = 'BeadSpec+ can install the old version again afterwards.'
const CANNOT_GO_BACK = 'BeadSpec+ cannot go back to the old version of this copy.'

const brew = (name: string) => ({
  method: 'homebrew' as const, label: 'Homebrew',
  commands: { install: `brew install ${name}`, update: `brew upgrade ${name}`, uninstall: `brew uninstall ${name}` },
})
const npm = (name: string, previous?: string) => ({
  method: 'npm' as const, label: 'npm', previous,
  commands: { install: `npm install -g ${name}@latest`, update: `npm install -g ${name}@latest`, uninstall: `npm uninstall -g ${name}`, ...(previous && { restore: `npm install -g ${name}@${previous}` }) },
})

const OPENSPEC_ALONE: ToolActionPlan = {
  action: 'install', supported: true, method: 'own', method_label: 'Its own installer', manual_command: null,
  command_preview: 'set -o pipefail; curl -fsSL https://openspec.dev/cli/install.sh | sh',
  notes: ['The program needs no Node.js and no administrator rights.'],
}

const TOOLS: readonly DemoTool[] = [
  {
    id: 'bd', name: 'Beads', binary: 'bd', group: 'core', home: 'gastownhall/beads', ...brew('beads'),
    description: 'Stores your issues and their history. BeadSpec+ needs it to show them.',
    path: '/opt/homebrew/bin/bd', version: '1.4.2', latest: '1.4.2', minimum: '1.3.0',
    notes: { update: ['Back up important projects first: a new version can change how issues are stored. Reopen your project afterwards.'] },
  },
  {
    id: 'openspec', name: 'OpenSpec', binary: 'openspec', group: 'core', home: 'Fission-AI/OpenSpec', ...npm('@fission-ai/openspec'),
    description: 'Keeps written plans for changes, and checks them. Needed to review and create plans.',
    path: '/opt/homebrew/bin/openspec', version: '2.4.1', latest: '2.4.2',
    notes: { install: ['Needs Node.js 22.20 or newer.'], update: ['Needs Node.js 22.20 or newer.'] },
  },
  {
    id: 'gc', name: 'Gas City', binary: 'gc', group: 'core', home: 'gastownhall/gascity', ...brew('gascity'),
    description: 'Runs coding agents that work on your issues. Optional.',
    path: '/opt/homebrew/bin/gc', version: '1.5.3', latest: '1.5.3',
    running: 'Gas City is running. Its agents can be working on issues, and the update can interrupt them.',
    notes: {
      update: ['Homebrew also updates Beads (bd) when needed. Run `gc start` for each city afterwards.'],
      uninstall: ['First stop your cities with `gc stop`, then run `gc supervisor uninstall`. Otherwise its background service stays behind.'],
    },
  },
  {
    id: 'gitnexus', name: 'GitNexus', binary: 'gitnexus', group: 'core', home: 'abhigyanpatwari/GitNexus', ...npm('gitnexus'),
    description: 'Maps your code, to show what a change can affect. Optional.',
    path: '/opt/homebrew/bin/gitnexus', version: '1.6.12', latest: '1.6.12', minimum: '1.6.5',
    notes: {
      install: ['Uses about 1.9 GB of disk space and needs Node.js 22.18 or 24.11 and newer.'],
      update: ['Uses about 1.9 GB of disk space and needs Node.js 22.18 or 24.11 and newer.'],
    },
  },
  {
    id: 'gh', name: 'GitHub CLI', binary: 'gh', group: 'helper', home: 'cli/cli', ...brew('gh'),
    description: 'Reads pull requests from GitHub for the Code changes tab.',
    path: '/opt/homebrew/bin/gh', version: '2.107.0', latest: '2.108.0',
  },
  {
    id: 'dolt', name: 'Dolt', binary: 'dolt', group: 'helper', home: 'dolthub/dolt', ...brew('dolt'),
    description: 'The database behind Beads and Gas City. Beads has its own copy, so a separate one is only needed for a database server.',
    latest: '2.9.0',
  },
  {
    id: 'ruflo', name: 'Ruflo', binary: 'ruflo', group: 'helper', home: 'ruvnet/ruflo', ...npm('ruflo', '3.87.0'),
    description: 'Keeps notes of coding agents. BeadSpec+ shows them in Memory.',
    path: '/opt/homebrew/bin/ruflo', version: '3.88.1', latest: '3.88.1',
  },
  {
    id: 'claude_code', name: 'Claude Code', binary: 'claude', group: 'agent', home: 'anthropics/claude-code', method: 'own', label: 'Its own update command',
    description: 'Coding agent from Anthropic.',
    path: '/Users/maya/.local/bin/claude', version: '2.1.356', latest: '2.1.357',
    commands: { update: '/Users/maya/.local/bin/claude update' },
    selfUpdate: 'Copies from Claude Code\'s own installer or npm update themselves in the background.',
    running: 'Claude Code is running. Open sessions keep the old version until they are started again, and can be interrupted.',
  },
  {
    id: 'codex', name: 'Codex', binary: 'codex', group: 'agent', home: 'openai/codex', ...npm('@openai/codex'),
    description: 'Coding agent from OpenAI.',
    path: '/opt/homebrew/bin/codex', version: '0.179.0', latest: '0.180.0',
  },
  {
    id: 'opencode', name: 'OpenCode', binary: 'opencode', group: 'agent', home: 'anomalyco/opencode', ...brew('opencode'),
    description: 'Open source coding agent for many models.', latest: '2.5.1',
  },
  {
    id: 't3code', name: 'T3 Code', binary: 't3', group: 'agent_environment', home: 'pingdotgg/t3code', method: 'unknown', label: 'By hand',
    description: 'Window for coding agents. This is its command, t3.',
    path: '/Users/maya/.local/bin/t3', version: '0.1.17', latest: '0.1.18',
    byHand: ['T3 Code asks before it restarts its background service, and that question cannot be answered in BeadSpec+.', 't3 update'],
    selfUpdate: 'The desktop app installs its own updates.',
  },
  {
    id: 'herdr', name: 'Herdr', binary: 'herdr', group: 'agent_environment', home: 'herdrdev/herdr', ...brew('herdr'),
    description: 'Runs several coding agents side by side in the terminal.',
    path: '/opt/homebrew/bin/herdr', version: '0.9.5', latest: '0.9.5',
  },
  {
    id: 'orca', name: 'Orca', binary: 'orca', group: 'agent_environment', home: 'stablyai/orca', method: 'unknown', label: 'By hand',
    description: 'Runs several coding agents at once, each in a worktree of its own.',
    path: '/usr/local/bin/orca', version: '1.4.321', latest: '1.4.321',
    commands: { install: 'brew install --cask stablyai/orca/orca' },
    selfUpdate: 'Orca looks for new versions itself. Copies from a deb or rpm package are updated by hand.',
  },
]

/** Where a tool of the demo is, for the other parts of the demo that show it. */
export function demoInstallOf(id: 't3code' | 'herdr' | 'orca'): { path: string; version: string } {
  const { path = '', version = '' } = TOOLS.find(tool => tool.id === id) ?? {}
  return { path, version }
}

function planOf(tool: DemoTool, action: ToolActionKind): ToolActionPlan {
  const command = tool.commands?.[action]
  const canGoBack = tool.method === 'npm'
  const notes = command
    ? [
        ...tool.notes?.[action] ?? [],
        ...action === 'update' ? [canGoBack ? CAN_GO_BACK : CANNOT_GO_BACK] : [],
        ...action === 'uninstall' ? [KEPT, ...tool.method === 'homebrew' ? [BREW_KEPT] : []] : [],
      ]
    : [action === 'update' && tool.byHand ? tool.byHand[0] : `This copy came from the tool's own installer (${tool.path ?? tool.binary}). See https://github.com/${tool.home}.`]
  return {
    action, supported: command !== undefined, method: tool.method, method_label: tool.label, command_preview: command ?? '',
    manual_command: action === 'update' && tool.byHand ? tool.byHand[1] : null, notes,
  }
}

function statusOf(tool: DemoTool, check: LatestCheck): ToolStatus {
  const installed = tool.version !== undefined
  const latest = check === 'known' ? null : tool.latest
  const tooOld = installed && tool.id === 'gitnexus' && tool.version !== tool.latest
  const update = latest !== null && installed && tool.version !== latest
  const warnings: UpdateWarning[] = tool.running ? [{ kind: 'running', text: tool.running }] : []
  return {
    id: tool.id, name: tool.name, binary: tool.binary, group: tool.group, description: tool.description,
    homepage: `https://github.com/${tool.home}`, release_notes: `https://github.com/${tool.home}/releases`, install_help: `https://github.com/${tool.home}#readme`,
    installed,
    status: !installed ? 'missing' : tooOld ? 'outdated_unsupported' : update ? 'update_available' : latest ? 'up_to_date' : 'installed',
    resolved_path: installed ? tool.path ?? null : null,
    installed_version: tool.version ?? null,
    latest_version: latest,
    min_supported_version: tool.minimum ?? null,
    install_method: installed ? tool.method : 'unknown',
    latest_check_error: null,
    notes: [],
    self_update: tool.selfUpdate ?? null,
    update_source_unknown: false,
    running: installed && tool.running !== undefined,
    update_warnings: installed ? warnings : [],
    previous_version: installed ? tool.previous ?? null : null,
    plans: {
      install: planOf(tool, 'install'),
      other_installs: tool.id === 'openspec' ? [OPENSPEC_ALONE] : [],
      update: planOf(tool, 'update'),
      uninstall: planOf(tool, 'uninstall'),
      restore: installed && tool.previous ? planOf(tool, 'restore') : null,
    },
  }
}

export function buildDemoToolsReport(
  targetPath: string | null,
  check: LatestCheck,
  gitnexus: DemoOptions['gitnexus'] = 'off',
  /** Versions that differ from the list above. Without a version the tool is not installed. */
  versions: Readonly<Record<string, string | undefined>> = {},
): ToolsEnvironmentReport {
  const gitnexusVersion = gitnexus === 'off' ? undefined : gitnexus === 'outdated' ? '1.6.2' : '1.6.12'
  const tools = TOOLS
    .map(tool => tool.id === 'gitnexus' ? { ...tool, version: gitnexusVersion } : tool)
    .map(tool => tool.id in versions ? { ...tool, version: versions[tool.id] } : tool)
  return {
    environment_kind: 'demo',
    environment_label: demoEnvironmentLabel(targetPath),
    target_path: targetPath,
    read_only: true,
    os: 'macos',
    arch: 'arm64',
    package_managers: ['brew', 'npm', 'curl'],
    latest_checked_at: check === 'known' ? null : NOW,
    tools: tools.map(tool => statusOf(tool, check)),
  }
}

const DEMO_WAYS: Record<DemoOptions['update'], AppRelease['way']> = {
  'in-app': { kind: 'in_app' },
  'wrong-signature': { kind: 'in_app' },
  page: { kind: 'page', reason: null },
  command: { kind: 'command', command: 'brew upgrade --cask beadspec', needs_file: false },
}

export function buildDemoAppRelease(check: LatestCheck, update: DemoOptions['update'] = 'in-app'): AppRelease {
  const known = check !== 'known'
  return {
    installed_version: '0.4.2',
    latest_version: known ? '0.5.0' : null,
    update_available: known,
    notes: known ? '### New\n\n- Tools & Updates finds coding agents and agent environments, and can update several tools one after another\n\n### Fixed\n\n- The list of issues keeps its place after a change' : '',
    download_page: `https://github.com/danmarc247/BeadSpecPlus/releases${known ? '/tag/v0.5.0' : ''}`,
    file_name: known ? 'BeadSpec_0.5.0_aarch64.dmg' : null,
    way: DEMO_WAYS[update],
    checked_at: known ? NOW : null,
    error: null,
  }
}

const NPM_FAILURE = [
  'npm error code EACCES',
  'npm error syscall mkdir',
  'npm error path /usr/local/lib/node_modules/@fission-ai',
  'npm error errno -13',
  "npm error Error: EACCES: permission denied, mkdir '/usr/local/lib/node_modules/@fission-ai'",
  'npm error The operation was rejected by your operating system.',
].join('\n')

/**
 * `failing`, `working` and `lost` pretend to run commands. With `working`, only the update of
 * OpenSpec fails. With `lost`, the connection breaks off after the first command, until the next try.
 */
export function createToolsHandlers({ tools: mode, update, gitnexus, openspec, gascity, ruflo }: Pick<DemoOptions, 'tools' | 'update' | 'gitnexus' | 'openspec' | 'gascity' | 'ruflo'>) {
  const isMissing = (id: string) =>
    (id === 'gc' ? gascity === 'not-installed' : mode === 'missing')
    || (id === 'openspec' && openspec === 'off')
    || (id === 'ruflo' && ruflo === 'off')
  const versions: Record<string, string | undefined> =
    Object.fromEntries(TOOLS.filter(tool => isMissing(tool.id)).map(tool => [tool.id, undefined]))
  let checked = false
  let connection: 'open' | 'used' | 'lost' = 'open'
  const LOST = 'The connection to the computer of the project was lost.'
  const report = (targetPath: string | null, check: LatestCheck): ToolsEnvironmentReport => {
    // Like the app, the demo keeps what it was told.
    checked ||= check !== 'known'
    const preview = buildDemoToolsReport(targetPath, checked ? 'now' : 'known', gitnexus, versions)
    return mode === 'preview' || mode === 'missing'
      ? preview
      : { ...preview, read_only: false, environment_label: 'Demo (nothing is really run)' }
  }
  let releaseChecked = false
  let isDownloadStopped = false
  return {
    inspectTools: (targetPath: string | null, check: LatestCheck) => {
      if (connection === 'lost') {
        connection = 'open'
        return fail(LOST)
      }
      return report(targetPath, check)
    },
    checkAppRelease: (check: LatestCheck) => {
      releaseChecked ||= check !== 'known'
      return buildDemoAppRelease(releaseChecked ? 'now' : 'known', update)
    },
    downloadAppUpdate: async () => {
      const total = 96_400_000
      isDownloadStopped = false
      for (let step = 0; step <= 20; step++) {
        if (isDownloadStopped) return false
        await emit('app_update_progress', { received: total * step / 20, total })
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      if (update !== 'wrong-signature') return true
      return fail({
        kind: 'wrong_signature', detail: 'The signature verification failed',
        message: 'The signature does not match the downloaded file, so it was deleted and not installed. The file can be damaged or changed by someone else. Try again later.',
      })
    },
    cancelAppUpdate: () => { isDownloadStopped = true; return true },
    listRunningWork: () => [],
    installAppUpdate: () => fail({ kind: 'other', message: 'This is the demo. Nothing is installed.', detail: null }),
    cancelToolAction: () => false,
    runToolAction: async (targetPath: string | null, { tool_id, action, command }: ConfirmedAction): Promise<ToolActionResult> => {
      if (mode === 'preview' || mode === 'missing') return fail('This is the demo. Commands are shown but not run.')
      const shared = { tool_id, action, environment_label: report(targetPath, 'known').environment_label, command_preview: command, truncated: false }
      if (mode === 'lost') {
        if (connection !== 'open') {
          connection = 'lost'
          return fail(LOST)
        }
        connection = 'used'
      }
      if (mode === 'failing' || (mode === 'working' && tool_id === 'openspec')) {
        return { ...shared, outcome: 'failed', message: 'The command failed with exit code 243.', output: NPM_FAILURE }
      }
      const tool = TOOLS.find(({ id }) => id === tool_id)
      await new Promise(resolve => setTimeout(resolve, 400))
      if (tool) versions[tool_id] = action === 'restore' ? tool.previous ?? tool.latest : tool.latest
      return { ...shared, outcome: 'succeeded', message: `${tool?.name} ${versions[tool_id]} is installed now.`, output: 'changed 1 package in 2s' }
    },
  }
}
